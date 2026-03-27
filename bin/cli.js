#!/usr/bin/env node

/**
 * MyClaudeCode CLI 入口
 *
 * 用于 npx my-claude-code 或全局安装后的命令行调用。
 * 此文件是 package.json 中 "bin" 字段的入口。
 */

import('../dist/index.js').catch((err) => {
  console.error('启动失败:', err.message);
  console.error('请先运行 `npm run build` 构建项目。');
  process.exit(1);
});
