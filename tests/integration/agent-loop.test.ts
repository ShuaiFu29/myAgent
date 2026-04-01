/**
 * Agent Loop 集成测试
 *
 * 使用 Mock LLM Provider 和真实 Tool System 验证 Agent 完整交互流程。
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AgentLoop, collectStreamResponse } from '../../src/core/agent-loop.js';
import { ContextManager } from '../../src/core/context-manager.js';
import { PermissionChecker } from '../../src/core/permission.js';
import { ToolRegistry } from '../../src/tools/registry.js';
import type {
  AgentCallbacks,
  Tool,
  ToolExecuteResult,
  ChatResponse,
  LLMProvider,
  ChatRequest,
  StreamChunk,
} from '../../src/core/types.js';
import { PermissionLevel } from '../../src/core/types.js';

// ============================================================
// 辅助工厂
// ============================================================

/** 创建按顺序返回预设响应的 Mock Provider（非流式） */
function createSequentialProvider(responses: ChatResponse[]): LLMProvider {
  let index = 0;
  return {
    async chat(_request: ChatRequest): Promise<ChatResponse> {
      if (index >= responses.length) {
        throw new Error('MockProvider: no more responses');
      }
      return responses[index++];
    },
    // eslint-disable-next-line require-yield
    async *chatStream(_request: ChatRequest): AsyncIterable<StreamChunk> {
      throw new Error('Not implemented in non-streaming mock');
    },
  };
}

/** 创建按顺序返回预设响应的 Mock Provider（支持流式） */
function createStreamingProvider(responses: ChatResponse[]): LLMProvider & { callCount: number } {
  let index = 0;
  const mock = {
    callCount: 0,
    async chat(_request: ChatRequest): Promise<ChatResponse> {
      throw new Error('Streaming provider should not use chat()');
    },
    async *chatStream(_request: ChatRequest): AsyncIterable<StreamChunk> {
      mock.callCount++;
      if (index >= responses.length) {
        throw new Error('MockProvider: no more responses');
      }
      const resp = responses[index++];
      // 将 ChatResponse 转为流式 chunks
      if (resp.content) {
        // 分片发送文本
        const text = resp.content;
        const chunkSize = 5;
        for (let i = 0; i < text.length; i += chunkSize) {
          yield { textDelta: text.slice(i, i + chunkSize) };
        }
      }
      if (resp.tool_calls && resp.tool_calls.length > 0) {
        for (let i = 0; i < resp.tool_calls.length; i++) {
          const tc = resp.tool_calls[i];
          yield {
            toolCallDelta: {
              index: i,
              id: tc.id,
              function: { name: tc.function.name, arguments: tc.function.arguments },
            },
          };
        }
      }
      yield {
        finishReason: resp.finish_reason,
        usage: resp.usage ?? { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      };
    },
  };
  return mock;
}

/** 创建纯文本响应 */
function textResponse(content: string): ChatResponse {
  return {
    id: `resp-${Date.now()}`,
    content,
    tool_calls: [],
    finish_reason: 'stop',
  };
}

/** 创建工具调用响应 */
function toolCallResponse(
  calls: Array<{ name: string; args: Record<string, unknown> }>,
): ChatResponse {
  return {
    id: `resp-${Date.now()}`,
    content: null,
    tool_calls: calls.map((c, i) => ({
      id: `call_${i}`,
      type: 'function' as const,
      function: {
        name: c.name,
        arguments: JSON.stringify(c.args),
      },
    })),
    finish_reason: 'tool_calls',
  };
}

/** 创建一个简单的 echo 工具（用于测试） */
function createEchoTool(): Tool {
  return {
    name: 'echo',
    description: 'Echo back the input',
    parameters: {
      type: 'object',
      properties: {
        message: { type: 'string', description: 'Message to echo' },
      },
      required: ['message'],
    },
    permissionLevel: PermissionLevel.SAFE,
    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      return {
        success: true,
        content: `Echo: ${params.message}`,
      };
    },
  };
}

/** 创建一个会失败的工具 */
function createFailingTool(): Tool {
  return {
    name: 'fail_tool',
    description: 'A tool that always fails',
    parameters: {
      type: 'object',
      properties: {},
    },
    permissionLevel: PermissionLevel.SAFE,
    async execute(): Promise<ToolExecuteResult> {
      throw new Error('Tool execution failed!');
    },
  };
}

/** 创建一个需要权限的工具 */
function createProtectedTool(): Tool {
  return {
    name: 'protected_tool',
    description: 'A protected tool',
    parameters: {
      type: 'object',
      properties: {
        data: { type: 'string' },
      },
      required: ['data'],
    },
    permissionLevel: PermissionLevel.DANGEROUS,
    async execute(params: Record<string, unknown>): Promise<ToolExecuteResult> {
      return {
        success: true,
        content: `Protected result: ${params.data}`,
      };
    },
  };
}

/** 创建 Mock 回调 */
function createMockCallbacks(): AgentCallbacks & {
  textChunks: string[];
  toolStarts: Array<{ name: string; params: Record<string, unknown> }>;
  toolEnds: Array<{ name: string; result: ToolExecuteResult }>;
  errors: Error[];
  completeCount: number;
} {
  const mock = {
    textChunks: [] as string[],
    toolStarts: [] as Array<{ name: string; params: Record<string, unknown> }>,
    toolEnds: [] as Array<{ name: string; result: ToolExecuteResult }>,
    errors: [] as Error[],
    completeCount: 0,

    onTextChunk: vi.fn((text: string) => {
      mock.textChunks.push(text);
    }),
    onToolStart: vi.fn((name: string, params: Record<string, unknown>) => {
      mock.toolStarts.push({ name, params });
    }),
    onToolEnd: vi.fn((name: string, result: ToolExecuteResult) => {
      mock.toolEnds.push({ name, result });
    }),
    onError: vi.fn((error: Error) => {
      mock.errors.push(error);
    }),
    onComplete: vi.fn(() => {
      mock.completeCount++;
    }),
    onPermissionRequest: vi.fn().mockResolvedValue(true),
  };
  return mock;
}

// ============================================================
// 测试
// ============================================================

describe('AgentLoop', () => {
  let toolRegistry: ToolRegistry;
  let contextManager: ContextManager;
  let permissionChecker: PermissionChecker;
  let callbacks: ReturnType<typeof createMockCallbacks>;

  beforeEach(() => {
    toolRegistry = new ToolRegistry();
    contextManager = new ContextManager({
      systemPrompt: 'You are a helpful assistant',
    });
    permissionChecker = new PermissionChecker(false);
    callbacks = createMockCallbacks();
    // 默认自动批准所有操作
    permissionChecker.setConfirmCallback(async () => true);
  });

  function createAgentLoop(provider: LLMProvider, maxIterations = 10, useStreaming = false): AgentLoop {
    return new AgentLoop({
      config: { provider, model: 'test-model', maxIterations, useStreaming },
      toolRegistry,
      contextManager,
      permissionChecker,
      callbacks,
    });
  }

  it('纯文本对话不应触发工具调用', async () => {
    const provider = createSequentialProvider([textResponse('Hello! 我是 AI 助手。')]);
    const agent = createAgentLoop(provider);

    await agent.run('你好');

    expect(callbacks.onTextChunk).toHaveBeenCalledWith('Hello! 我是 AI 助手。');
    expect(callbacks.onToolStart).not.toHaveBeenCalled();
    expect(callbacks.onComplete).toHaveBeenCalledTimes(1);
    expect(callbacks.errors).toHaveLength(0);
  });

  it('单次工具调用应正确执行', async () => {
    toolRegistry.register(createEchoTool());

    const provider = createSequentialProvider([
      // 第一轮：LLM 决定调用工具
      toolCallResponse([{ name: 'echo', args: { message: 'hello' } }]),
      // 第二轮：收到工具结果后回复文本
      textResponse('工具返回了: Echo: hello'),
    ]);

    const agent = createAgentLoop(provider);
    await agent.run('测试一下 echo 工具');

    expect(callbacks.toolStarts).toHaveLength(1);
    expect(callbacks.toolStarts[0].name).toBe('echo');
    expect(callbacks.toolEnds).toHaveLength(1);
    expect(callbacks.toolEnds[0].result.content).toBe('Echo: hello');
    expect(callbacks.onComplete).toHaveBeenCalledTimes(1);
  });

  it('连续两次工具调用应正确执行', async () => {
    toolRegistry.register(createEchoTool());

    const provider = createSequentialProvider([
      // 第一轮：调用 echo
      toolCallResponse([{ name: 'echo', args: { message: 'first' } }]),
      // 第二轮：再调用 echo
      toolCallResponse([{ name: 'echo', args: { message: 'second' } }]),
      // 第三轮：回复文本
      textResponse('两次 echo 完成'),
    ]);

    const agent = createAgentLoop(provider);
    await agent.run('做两次 echo');

    expect(callbacks.toolStarts).toHaveLength(2);
    expect(callbacks.toolStarts[0].params).toEqual({ message: 'first' });
    expect(callbacks.toolStarts[1].params).toEqual({ message: 'second' });
    expect(callbacks.onComplete).toHaveBeenCalledTimes(1);
  });

  it('单次响应包含多个 tool_calls 应全部执行', async () => {
    toolRegistry.register(createEchoTool());

    const provider = createSequentialProvider([
      // 一次返回两个工具调用
      toolCallResponse([
        { name: 'echo', args: { message: 'aaa' } },
        { name: 'echo', args: { message: 'bbb' } },
      ]),
      textResponse('两个 echo 结果已返回'),
    ]);

    const agent = createAgentLoop(provider);
    await agent.run('同时 echo 两个消息');

    expect(callbacks.toolStarts).toHaveLength(2);
    expect(callbacks.toolEnds).toHaveLength(2);
    expect(callbacks.toolEnds[0].result.content).toBe('Echo: aaa');
    expect(callbacks.toolEnds[1].result.content).toBe('Echo: bbb');
  });

  it('工具执行失败时 LLM 应收到错误信息', async () => {
    toolRegistry.register(createFailingTool());

    const provider = createSequentialProvider([
      toolCallResponse([{ name: 'fail_tool', args: {} }]),
      textResponse('工具执行失败了，让我换个方式'),
    ]);

    const agent = createAgentLoop(provider);
    await agent.run('执行 fail_tool');

    expect(callbacks.toolEnds).toHaveLength(1);
    expect(callbacks.toolEnds[0].result.success).toBe(false);
    expect(callbacks.toolEnds[0].result.content).toContain('Tool execution failed');
    // Agent 仍然完成（LLM 处理了错误）
    expect(callbacks.onComplete).toHaveBeenCalledTimes(1);
  });

  it('达到最大迭代次数应强制停止', async () => {
    toolRegistry.register(createEchoTool());

    // LLM 一直调用工具不停（每次参数不同以避免死循环检测）
    const infiniteResponses = Array.from({ length: 5 }, (_, i) =>
      toolCallResponse([{ name: 'echo', args: { message: `loop-${i}` } }]),
    );

    const provider = createSequentialProvider(infiniteResponses);
    const agent = createAgentLoop(provider, 3); // 最大 3 轮

    await agent.run('无限循环');

    expect(callbacks.toolStarts).toHaveLength(3);
    expect(callbacks.errors).toHaveLength(1);
    expect(callbacks.errors[0].message).toContain('最大迭代次数');
  });

  it('回调函数应在正确时机被触发', async () => {
    toolRegistry.register(createEchoTool());

    const callOrder: string[] = [];

    callbacks.onTextChunk = vi.fn(() => callOrder.push('text'));
    callbacks.onToolStart = vi.fn(() => callOrder.push('tool_start'));
    callbacks.onToolEnd = vi.fn(() => callOrder.push('tool_end'));
    callbacks.onComplete = vi.fn(() => callOrder.push('complete'));

    const provider = createSequentialProvider([
      toolCallResponse([{ name: 'echo', args: { message: 'test' } }]),
      textResponse('完成'),
    ]);

    const agent = createAgentLoop(provider);
    await agent.run('test');

    expect(callOrder).toEqual(['tool_start', 'tool_end', 'text', 'complete']);
  });

  it('权限被拒绝时应跳过工具执行', async () => {
    toolRegistry.register(createProtectedTool());

    // 权限始终拒绝
    permissionChecker.setConfirmCallback(async () => false);

    const provider = createSequentialProvider([
      toolCallResponse([{ name: 'protected_tool', args: { data: 'secret' } }]),
      textResponse('操作被拒绝了'),
    ]);

    const agent = createAgentLoop(provider);
    await agent.run('执行受保护的工具');

    // onToolStart 不应被调用（权限被拒绝）
    expect(callbacks.toolStarts).toHaveLength(0);
    expect(callbacks.onComplete).toHaveBeenCalledTimes(1);
  });

  it('消息历史应正确维护', async () => {
    toolRegistry.register(createEchoTool());

    const provider = createSequentialProvider([
      toolCallResponse([{ name: 'echo', args: { message: 'hi' } }]),
      textResponse('echo 结果是 hi'),
    ]);

    const agent = createAgentLoop(provider);
    await agent.run('echo hi');

    const messages = contextManager.getMessages();

    // 应包含: user → assistant(tool_call) → tool(result) → assistant(text)
    expect(messages).toHaveLength(4);
    expect(messages[0].role).toBe('user');
    expect(messages[0].content).toBe('echo hi');
    expect(messages[1].role).toBe('assistant');
    expect(messages[1].tool_calls).toHaveLength(1);
    expect(messages[2].role).toBe('tool');
    expect(messages[2].content).toBe('Echo: hi');
    expect(messages[3].role).toBe('assistant');
    expect(messages[3].content).toBe('echo 结果是 hi');
  });

  it('调用不存在的工具应返回错误消息给 LLM', async () => {
    const provider = createSequentialProvider([
      toolCallResponse([{ name: 'nonexistent', args: {} }]),
      textResponse('抱歉，那个工具不存在'),
    ]);

    const agent = createAgentLoop(provider);
    await agent.run('使用一个不存在的工具');

    // 验证 tool result 消息中包含错误
    const messages = contextManager.getMessages();
    const toolResultMsg = messages.find((m) => m.role === 'tool');
    expect(toolResultMsg?.content).toContain('未知的工具');
  });

  // ============================================================
  // 流式模式测试
  // ============================================================

  it('流式模式：纯文本对话应逐块接收', async () => {
    const provider = createStreamingProvider([textResponse('Hello! 我是 AI 助手。')]);
    const agent = createAgentLoop(provider, 10, true);

    await agent.run('你好');

    // 流式模式下 onTextChunk 会被多次调用（分块）
    expect(callbacks.textChunks.length).toBeGreaterThanOrEqual(1);
    expect(callbacks.textChunks.join('')).toBe('Hello! 我是 AI 助手。');
    expect(callbacks.onToolStart).not.toHaveBeenCalled();
    expect(callbacks.onComplete).toHaveBeenCalledTimes(1);
  });

  it('流式模式：工具调用应正确执行', async () => {
    toolRegistry.register(createEchoTool());

    const provider = createStreamingProvider([
      toolCallResponse([{ name: 'echo', args: { message: 'stream-test' } }]),
      textResponse('流式工具结果'),
    ]);

    const agent = createAgentLoop(provider, 10, true);
    await agent.run('流式测试 echo');

    expect(callbacks.toolStarts).toHaveLength(1);
    expect(callbacks.toolStarts[0].name).toBe('echo');
    expect(callbacks.toolEnds).toHaveLength(1);
    expect(callbacks.toolEnds[0].result.content).toBe('Echo: stream-test');
    expect(callbacks.onComplete).toHaveBeenCalledTimes(1);
    expect(provider.callCount).toBe(2);
  });

  it('流式模式：onThinkingStart/onThinkingEnd 应被正确调用', async () => {
    const thinkingEvents: string[] = [];
    callbacks.onThinkingStart = vi.fn(() => thinkingEvents.push('start'));
    callbacks.onThinkingEnd = vi.fn(() => thinkingEvents.push('end'));

    const provider = createStreamingProvider([textResponse('思考完毕')]);
    const agent = createAgentLoop(provider, 10, true);

    await agent.run('测试思考回调');

    expect(callbacks.onThinkingStart).toHaveBeenCalled();
    expect(callbacks.onThinkingEnd).toHaveBeenCalled();
    // 思考开始应在结束之前
    expect(thinkingEvents.indexOf('start')).toBeLessThan(thinkingEvents.indexOf('end'));
  });
});

// ============================================================
// collectStreamResponse 测试
// ============================================================

describe('collectStreamResponse', () => {
  it('应从文本流中收集完整响应', async () => {
    async function* textStream(): AsyncIterable<StreamChunk> {
      yield { textDelta: 'Hello' };
      yield { textDelta: ' World' };
      yield { finishReason: 'stop', usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } };
    }

    const chunks: string[] = [];
    const response = await collectStreamResponse(textStream(), (t) => chunks.push(t));

    expect(response.content).toBe('Hello World');
    expect(response.tool_calls).toHaveLength(0);
    expect(response.finish_reason).toBe('stop');
    expect(chunks).toEqual(['Hello', ' World']);
  });

  it('应从工具调用流中正确组装 tool_calls', async () => {
    async function* toolStream(): AsyncIterable<StreamChunk> {
      yield { toolCallDelta: { index: 0, id: 'call_1', function: { name: 'echo', arguments: '' } } };
      yield { toolCallDelta: { index: 0, function: { arguments: '{"msg":' } } };
      yield { toolCallDelta: { index: 0, function: { arguments: '"hi"}' } } };
      yield { finishReason: 'tool_calls' };
    }

    const response = await collectStreamResponse(toolStream());

    expect(response.tool_calls).toHaveLength(1);
    expect(response.tool_calls[0].id).toBe('call_1');
    expect(response.tool_calls[0].function.name).toBe('echo');
    expect(response.tool_calls[0].function.arguments).toBe('{"msg":"hi"}');
    expect(response.finish_reason).toBe('tool_calls');
  });

  it('应支持多个并行 tool_calls', async () => {
    async function* multiToolStream(): AsyncIterable<StreamChunk> {
      yield { toolCallDelta: { index: 0, id: 'c1', function: { name: 'tool_a', arguments: '{}' } } };
      yield { toolCallDelta: { index: 1, id: 'c2', function: { name: 'tool_b', arguments: '{}' } } };
      yield { finishReason: 'tool_calls' };
    }

    const response = await collectStreamResponse(multiToolStream());

    expect(response.tool_calls).toHaveLength(2);
    expect(response.tool_calls[0].function.name).toBe('tool_a');
    expect(response.tool_calls[1].function.name).toBe('tool_b');
  });
});
