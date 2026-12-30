# 贡献与工程约定

## 准备环境

使用 Node.js 22 或 24 和 Python 3.9 以上版本。根目录的 `.nvmrc` 指向 Node.js 24。

```sh
npm ci --ignore-scripts
npm run verify
```

验证包括 Prettier、文档链接与图形结构、发布清单和 Node 内置测试。测试使用内存数据库和模拟的模型响应，无需配置真实密钥。不要为跑测试提供生产连接。

## 提交改动

1. 在独立分支上完成单一目的的修改。入口保留在根目录，实验逻辑放在 `src/`，浏览器代码放在 `public/`。
2. 在 `test/` 中添加可复现的测试。新增可分发文件需要同步更新 `package.json` 的 `files` 和 `scripts/release.py` 的清单。
3. 用 `npm run format` 统一格式，检查 `git diff`，仅暂存预期改动。
4. 运行 `git diff --cached --check` 和 `npm run verify`。可选执行 `git config --local core.hooksPath .githooks`，让本仓库提交前自动检查暂存文件、发布清单和文档。
5. 提交信息使用简短的动词短语，例如 `fix: preserve zero-sale products in grouped queries`。拉取请求说明动机、测试方法、结果及已知限制。

## 修改实验时

- 新增查询构造器要覆盖漏行、空值、顺序和数值错误。所有可执行 SQL 来自注册模板或受限参数。
- 修改排序算法时注明训练集、留出集、对照方法和候选预算。调整任务集合或计时规则时更新协议编号，避免旧实验被当成同一协议。
- 测试断言应基于正确性、样本完整性和隔离约束。不要要求共享 CI 主机达到某个绝对耗时。
- 修改模型接入时，增加模拟请求测试，覆盖无效响应、超时、会话隔离和密钥回显。
- 注意更新中文与英文首页的共用指标。只发布脱敏汇总，保留退步案例。

## 交付前检查

```sh
npm run verify
npm run release
```

压缩包位于 `dist/`，由文件清单构建。准备分发时在空目录解压，重跑安装和验证，再确认首页能打开。请同时遵守[安全说明](SECURITY.md)。
