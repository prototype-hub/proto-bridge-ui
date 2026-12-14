# PrototypeHub 前端

本仓用 Vue 3、TypeScript 和 Ant Design Vue 提供管理、预览及分享界面。先核对涉及仓库的 Git 根、分支和已有差异。审计只读，保留用户修改。独立扩展和基础前端分别验证，交付动作按当次授权执行。

## 从任务入口开始

- 路由、会话、主题和扩展注册看 src/app。账号、菜单与角色看 src/modules/authentication-manager-ui。
- 项目、版本、评审、预览、分享看 src/modules/protohub-manager-ui，从页面和 hooks 追到 api、types、locales 与对应测试。
- 复用 src/shared 的 API 客户端、查询控件、表单、会话管理和样式。接口看 docs/public/API.md，部署看 DEPLOYMENT.md，发行看 RELEASE.md。

## 必须保持

- 菜单与按钮用于交互提示，资源授权由服务端决定。公开身份请求和管理凭据分离。原型 iframe 保持隔离。
- 保留修订身份、并发编辑冲突、创建重试键及取消处理。切换路由、身份或关闭弹窗后，旧响应不得覆盖新状态。
- 页面调整检查中英文、窄屏、键盘焦点，以及加载、空、失败、无权限和重试状态。

## 验证

Node 与 pnpm 以 package.json 为准。按影响运行 pnpm typecheck、相关 Vitest 和浏览器用例。完整检查按 CONTRIBUTING.md 与 docs/public/DEVELOPMENT.md。区分 Mock、真实后端和目标环境结果。
本地生产构建使用 pnpm build。执行镜像脚本前核对清理和推送行为，不从“构建”推定外发授权。联调先确认开发代理目标，避免使用不明环境。
