/**
 * code-indexer.ts 查询 API 与依赖提取 单元测试
 *
 * 覆盖：findSymbol / findSymbolsInFile / findSymbolsByKind / findDependencies /
 *       getFileDependencies / extractDependencies (TS/Python/Go) / calculateMatchScore
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CodeIndexer } from '../../../src/core/code-indexer.js';
import type { CodeIndex, FileSymbols } from '../../../src/core/code-indexer.js';

// 模拟 fs 避免真实文件 I/O
vi.mock('node:fs/promises', () => ({
  readFile: vi.fn().mockResolvedValue(''),
  writeFile: vi.fn().mockResolvedValue(undefined),
  mkdir: vi.fn().mockResolvedValue(undefined),
  readdir: vi.fn().mockResolvedValue([]),
  stat: vi.fn().mockResolvedValue({ isFile: () => true, isDirectory: () => false, size: 100 }),
  access: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('node:fs', () => ({
  existsSync: vi.fn().mockReturnValue(false),
  watch: vi.fn().mockReturnValue({ close: vi.fn() }),
}));

// ── 测试用的模拟数据 ────────────────────────────────────────────

function createMockIndex(): CodeIndex {
  const symbols: Record<string, FileSymbols> = {
    'src/core/agent-loop.ts': {
      filePath: 'src/core/agent-loop.ts',
      hash: 'abc123',
      symbols: [
        { name: 'AgentLoop', kind: 'class', exported: true, line: 10, extends: 'EventEmitter' },
        { name: 'AgentConfig', kind: 'interface', exported: true, line: 5 },
        { name: 'runIteration', kind: 'method', exported: false, line: 50 },
      ],
      dependencies: [
        { source: './types.js', importedNames: ['Message', 'MessageContent'], hasDefault: false, hasNamespace: false },
        { source: 'node:events', importedNames: ['EventEmitter'], hasDefault: false, hasNamespace: false },
      ],
    },
    'src/core/context-manager.ts': {
      filePath: 'src/core/context-manager.ts',
      hash: 'def456',
      symbols: [
        { name: 'ContextManager', kind: 'class', exported: true, line: 15 },
        { name: 'getTokenCount', kind: 'function', exported: true, line: 80 },
        { name: 'ContextStatus', kind: 'type', exported: true, line: 3 },
      ],
      dependencies: [
        { source: './agent-loop.js', importedNames: ['AgentLoop'], hasDefault: false, hasNamespace: false },
      ],
    },
    'src/llm/provider.ts': {
      filePath: 'src/llm/provider.ts',
      hash: 'ghi789',
      symbols: [
        { name: 'LLMProvider', kind: 'interface', exported: true, line: 1 },
        { name: 'OpenAICompatProvider', kind: 'class', exported: true, line: 20, implements: ['LLMProvider'] },
        { name: 'AnthropicProvider', kind: 'class', exported: true, line: 100, implements: ['LLMProvider'] },
      ],
    },
    'src/tools/file-tools.ts': {
      filePath: 'src/tools/file-tools.ts',
      hash: 'jkl012',
      symbols: [
        { name: 'readFileTool', kind: 'const', exported: true, line: 5 },
        { name: 'writeFileTool', kind: 'const', exported: true, line: 30 },
        { name: 'searchFilesTool', kind: 'const', exported: true, line: 55 },
      ],
      dependencies: [
        { source: '../core/agent-loop.js', importedNames: ['AgentLoop'], hasDefault: false, hasNamespace: false },
      ],
    },
  };

  const files = Object.values(symbols);
  return {
    rootDir: '/test/project',
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-01T00:00:00Z',
    files,
    totalFiles: files.length,
    totalSymbols: files.reduce((sum, f) => sum + f.symbols.length, 0),
  };
}

describe('CodeIndexer — 查询 API', () => {
  let indexer: CodeIndexer;
  let mockIndex: CodeIndex;

  beforeEach(() => {
    indexer = new CodeIndexer({ workingDir: '/test/project' });
    mockIndex = createMockIndex();
    // 直接设置内部缓存，避免文件 I/O
    (indexer as any)._cachedIndex = mockIndex;
  });

  // ── findSymbol ─────────────────────────────────────────────────

  describe('findSymbol', () => {
    it('精确匹配应返回 score=1.0', async () => {
      const results = await indexer.findSymbol('AgentLoop');
      expect(results.length).toBeGreaterThan(0);
      const exact = results.find(r => r.symbol.name === 'AgentLoop');
      expect(exact).toBeDefined();
      expect(exact!.score).toBe(1.0);
    });

    it('前缀匹配应返回 score=0.9', async () => {
      const results = await indexer.findSymbol('Agent');
      const match = results.find(r => r.symbol.name === 'AgentLoop');
      expect(match).toBeDefined();
      expect(match!.score).toBe(0.9);
    });

    it('后缀匹配应返回 score=0.7', async () => {
      const results = await indexer.findSymbol('Loop');
      const match = results.find(r => r.symbol.name === 'AgentLoop');
      expect(match).toBeDefined();
      expect(match!.score).toBe(0.7);
    });

    it('子串匹配应返回 score=0.5', async () => {
      const results = await indexer.findSymbol('entLo');
      const match = results.find(r => r.symbol.name === 'AgentLoop');
      expect(match).toBeDefined();
      expect(match!.score).toBe(0.5);
    });

    it('无匹配应返回空数组', async () => {
      const results = await indexer.findSymbol('NonExistentSymbol');
      expect(results.length).toBe(0);
    });

    it('大小写不敏感', async () => {
      const results = await indexer.findSymbol('agentloop');
      expect(results.find(r => r.symbol.name === 'AgentLoop')).toBeDefined();
    });

    it('结果按 score 降序排列', async () => {
      const results = await indexer.findSymbol('Provider');
      for (let i = 1; i < results.length; i++) {
        expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
      }
    });

    it('exportedOnly 选项应过滤非导出符号', async () => {
      const results = await indexer.findSymbol('runIteration', { exportedOnly: true });
      expect(results.length).toBe(0);

      const allResults = await indexer.findSymbol('runIteration');
      expect(allResults.length).toBeGreaterThan(0);
    });

    it('kind 选项应限制符号类型', async () => {
      const results = await indexer.findSymbol('Agent', { kind: 'class' });
      expect(results.every(r => r.symbol.kind === 'class')).toBe(true);
    });

    it('limit 选项应限制结果数', async () => {
      const results = await indexer.findSymbol('Provider', { limit: 2 });
      expect(results.length).toBeLessThanOrEqual(2);
    });

    it('索引为空时应返回空数组', async () => {
      (indexer as any)._cachedIndex = null;
      const results = await indexer.findSymbol('AgentLoop');
      expect(results).toEqual([]);
    });
  });

  // ── findSymbolsInFile ──────────────────────────────────────────

  describe('findSymbolsInFile', () => {
    it('应返回指定文件的所有符号', async () => {
      const symbols = await indexer.findSymbolsInFile('src/core/agent-loop.ts');
      expect(symbols.length).toBe(3);
      expect(symbols.map(s => s.name)).toContain('AgentLoop');
      expect(symbols.map(s => s.name)).toContain('AgentConfig');
      expect(symbols.map(s => s.name)).toContain('runIteration');
    });

    it('文件不存在时应返回空数组', async () => {
      const symbols = await indexer.findSymbolsInFile('nonexistent.ts');
      expect(symbols).toEqual([]);
    });

    it('索引为空时应返回空数组', async () => {
      (indexer as any)._cachedIndex = null;
      const symbols = await indexer.findSymbolsInFile('src/core/agent-loop.ts');
      expect(symbols).toEqual([]);
    });
  });

  // ── findSymbolsByKind ──────────────────────────────────────────

  describe('findSymbolsByKind', () => {
    it('应找到所有 class 符号', async () => {
      const results = await indexer.findSymbolsByKind('class');
      const names = results.map(r => r.symbol.name);
      expect(names).toContain('AgentLoop');
      expect(names).toContain('ContextManager');
      expect(names).toContain('OpenAICompatProvider');
      expect(names).toContain('AnthropicProvider');
    });

    it('应找到所有 interface 符号', async () => {
      const results = await indexer.findSymbolsByKind('interface');
      const names = results.map(r => r.symbol.name);
      expect(names).toContain('AgentConfig');
      expect(names).toContain('LLMProvider');
    });

    it('所有结果 score 应为 1.0', async () => {
      const results = await indexer.findSymbolsByKind('function');
      for (const r of results) {
        expect(r.score).toBe(1.0);
      }
    });

    it('没有该类型时应返回空数组', async () => {
      const results = await indexer.findSymbolsByKind('enum');
      expect(results).toEqual([]);
    });
  });

  // ── findDependencies ───────────────────────────────────────────

  describe('findDependencies', () => {
    it('应找到符号的定义位置', async () => {
      const deps = await indexer.findDependencies('AgentLoop');
      expect(deps.definedIn).toContain('src/core/agent-loop.ts');
    });

    it('应找到哪些文件依赖了该符号', async () => {
      const deps = await indexer.findDependencies('AgentLoop');
      expect(deps.usedBy.length).toBeGreaterThan(0);
      const importers = deps.usedBy.map(u => u.filePath);
      expect(importers).toContain('src/core/context-manager.ts');
      expect(importers).toContain('src/tools/file-tools.ts');
    });

    it('未定义也未导入的符号应返回空', async () => {
      const deps = await indexer.findDependencies('NoSuchSymbol');
      expect(deps.definedIn).toEqual([]);
      expect(deps.usedBy).toEqual([]);
    });

    it('索引为空时应返回空', async () => {
      (indexer as any)._cachedIndex = null;
      const deps = await indexer.findDependencies('AgentLoop');
      expect(deps.definedIn).toEqual([]);
      expect(deps.usedBy).toEqual([]);
    });
  });

  // ── getFileDependencies ────────────────────────────────────────

  describe('getFileDependencies', () => {
    it('应返回文件的依赖列表', async () => {
      const deps = await indexer.getFileDependencies('src/core/agent-loop.ts');
      expect(deps.length).toBe(2);
      expect(deps[0].source).toBe('./types.js');
      expect(deps[0].importedNames).toContain('Message');
    });

    it('无依赖的文件应返回空数组', async () => {
      const deps = await indexer.getFileDependencies('src/llm/provider.ts');
      expect(deps).toEqual([]);
    });

    it('文件不存在时应返回空数组', async () => {
      const deps = await indexer.getFileDependencies('nonexistent.ts');
      expect(deps).toEqual([]);
    });
  });
});

// ── 依赖提取测试 ──────────────────────────────────────────────

describe('CodeIndexer — extractDependencies', () => {
  let indexer: CodeIndexer;

  beforeEach(() => {
    indexer = new CodeIndexer({ workingDir: '/test/project' });
  });

  // ── TypeScript / JavaScript ──────────────────────────────────

  describe('TS/JS 依赖提取', () => {
    it('应提取命名导入', () => {
      const content = `import { Foo, Bar } from './module';`;
      const deps = indexer.extractDependencies(content, '.ts');
      expect(deps.length).toBe(1);
      expect(deps[0].source).toBe('./module');
      expect(deps[0].importedNames).toContain('Foo');
      expect(deps[0].importedNames).toContain('Bar');
      expect(deps[0].hasDefault).toBe(false);
      expect(deps[0].hasNamespace).toBe(false);
    });

    it('应提取默认导入', () => {
      const content = `import React from 'react';`;
      const deps = indexer.extractDependencies(content, '.tsx');
      expect(deps.length).toBe(1);
      expect(deps[0].importedNames).toContain('React');
      expect(deps[0].hasDefault).toBe(true);
    });

    it('应提取默认 + 命名混合导入', () => {
      const content = `import chalk, { Color } from 'chalk';`;
      const deps = indexer.extractDependencies(content, '.ts');
      expect(deps.length).toBe(1);
      expect(deps[0].importedNames).toContain('chalk');
      expect(deps[0].importedNames).toContain('Color');
      expect(deps[0].hasDefault).toBe(true);
    });

    it('应提取命名空间导入', () => {
      const content = `import * as fs from 'node:fs';`;
      const deps = indexer.extractDependencies(content, '.ts');
      expect(deps.length).toBe(1);
      expect(deps[0].source).toBe('node:fs');
      expect(deps[0].importedNames).toContain('fs');
      expect(deps[0].hasNamespace).toBe(true);
    });

    it('应提取副作用导入', () => {
      const content = `import './styles.css';`;
      const deps = indexer.extractDependencies(content, '.js');
      expect(deps.length).toBe(1);
      expect(deps[0].source).toBe('./styles.css');
      expect(deps[0].importedNames).toEqual([]);
    });

    it('应提取 type 导入', () => {
      const content = `import type { Message } from './types.js';`;
      const deps = indexer.extractDependencies(content, '.ts');
      expect(deps.length).toBe(1);
      expect(deps[0].importedNames).toContain('Message');
    });

    it('应处理 as 别名', () => {
      const content = `import { Foo as Bar, Baz } from './module';`;
      const deps = indexer.extractDependencies(content, '.ts');
      expect(deps[0].importedNames).toContain('Foo');
      expect(deps[0].importedNames).toContain('Baz');
      // 别名被去除
      expect(deps[0].importedNames).not.toContain('Bar');
    });

    it('多行导入应逐行解析', () => {
      const content = [
        `import { A } from './a';`,
        `import { B } from './b';`,
        `import * as C from './c';`,
      ].join('\n');
      const deps = indexer.extractDependencies(content, '.ts');
      expect(deps.length).toBe(3);
    });
  });

  // ── Python ───────────────────────────────────────────────────

  describe('Python 依赖提取', () => {
    it('应提取 from ... import 语句', () => {
      const content = `from os.path import join, exists`;
      const deps = indexer.extractDependencies(content, '.py');
      expect(deps.length).toBe(1);
      expect(deps[0].source).toBe('os.path');
      expect(deps[0].importedNames).toContain('join');
      expect(deps[0].importedNames).toContain('exists');
    });

    it('应提取 import module 语句', () => {
      const content = `import json`;
      const deps = indexer.extractDependencies(content, '.py');
      expect(deps.length).toBe(1);
      expect(deps[0].source).toBe('json');
      expect(deps[0].importedNames).toContain('json');
      expect(deps[0].hasNamespace).toBe(true);
    });

    it('应处理 as 别名', () => {
      const content = `import numpy as np`;
      const deps = indexer.extractDependencies(content, '.py');
      expect(deps.length).toBe(1);
      expect(deps[0].source).toBe('numpy');
    });

    it('多行导入应全部提取', () => {
      const content = [
        `from os import path`,
        `import sys`,
        `from typing import List, Dict`,
      ].join('\n');
      const deps = indexer.extractDependencies(content, '.py');
      expect(deps.length).toBe(3);
    });
  });

  // ── Go ───────────────────────────────────────────────────────

  describe('Go 依赖提取', () => {
    it('应提取单行 import', () => {
      const content = `import "fmt"`;
      const deps = indexer.extractDependencies(content, '.go');
      expect(deps.length).toBe(1);
      expect(deps[0].source).toBe('fmt');
      expect(deps[0].importedNames).toContain('fmt');
    });

    it('应提取多行 import 块', () => {
      const content = `
import (
  "fmt"
  "os"
  "net/http"
)`;
      const deps = indexer.extractDependencies(content, '.go');
      expect(deps.length).toBe(3);
      expect(deps.map(d => d.source)).toContain('fmt');
      expect(deps.map(d => d.source)).toContain('os');
      expect(deps.map(d => d.source)).toContain('net/http');
    });

    it('应处理带别名的导入', () => {
      const content = `
import (
  myhttp "net/http"
)`;
      const deps = indexer.extractDependencies(content, '.go');
      expect(deps.length).toBe(1);
      expect(deps[0].source).toBe('net/http');
      expect(deps[0].importedNames).toContain('myhttp');
    });

    it('importedNames 应包含包名最后一部分', () => {
      const content = `import "net/http"`;
      const deps = indexer.extractDependencies(content, '.go');
      expect(deps[0].importedNames).toContain('http');
    });
  });

  // ── 不支持的语言 ──────────────────────────────────────────────

  describe('不支持的语言', () => {
    it('应返回空数组', () => {
      const deps = indexer.extractDependencies('#include <stdio.h>', '.c');
      expect(deps).toEqual([]);
    });

    it('.rs 文件应返回空数组', () => {
      const deps = indexer.extractDependencies('use std::io;', '.rs');
      expect(deps).toEqual([]);
    });
  });
});

// ── extends / implements 提取 ─────────────────────────────────

describe('CodeIndexer — 继承关系提取', () => {
  let indexer: CodeIndexer;

  beforeEach(() => {
    indexer = new CodeIndexer({ workingDir: '/test/project' });
  });

  it('应提取 class extends 信息', async () => {
    // 注入带继承信息的索引
    (indexer as any)._cachedIndex = createMockIndex();

    const results = await indexer.findSymbol('AgentLoop');
    const agentLoop = results.find(r => r.symbol.name === 'AgentLoop');
    expect(agentLoop).toBeDefined();
    expect(agentLoop!.symbol.extends).toBe('EventEmitter');
  });

  it('应提取 class implements 信息', async () => {
    (indexer as any)._cachedIndex = createMockIndex();

    const results = await indexer.findSymbol('OpenAICompatProvider');
    const provider = results.find(r => r.symbol.name === 'OpenAICompatProvider');
    expect(provider).toBeDefined();
    expect(provider!.symbol.implements).toContain('LLMProvider');
  });
});
