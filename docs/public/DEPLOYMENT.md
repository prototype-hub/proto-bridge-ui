# 部署与浏览器边界

README保留Docker、Nginx和子路径配置示例。构建时 `VITE_*` 决定静态产物配置；容器启动时 `API_BASE_PATH`/`SERVER_NAME` 决定Nginx上游与站点名，不能混用。`pnpm preview`用于本地检查，不替代正式Web服务。

## 本地镜像与 Compose

`Dockerfile` 只打包已生成的 `dist/`。仅构建本地镜像时，使用以下命令。

```bash
pnpm install --frozen-lockfile && pnpm build && docker build -t proto-bridge-ui:local .
```

`build.sh` 会清空 `dist/` 并在构建后尝试推送镜像，前序失败仍可能推送同名旧镜像。仅在确认发布目标和产物后使用发布流程。需要本地启动服务时，可使用 Compose。

```bash
export API_BASE_PATH=http://host.docker.internal:8845/
export SERVER_NAME=proto.example.com
docker compose config --quiet
docker compose up -d --build
```

Compose 不依赖外部命名网络，提供宿主机网关映射。上例适用于宿主机发布的配套后端 Compose 端口；本地 JAR 默认 `8080`，应按实际环境设置上游。另一个 Docker 网络内的后端需共享网络或改为实际可达地址。`API_BASE_PATH` 必须显式非空且使用 HTTP(S)；容器自己的 `127.0.0.1` 不能指代宿主机。

## 部署验收

生产使用HTTPS，保留history回退，正确处理`/api`前缀与上游末尾斜杠。容器里的localhost指自身，后端地址使用共享网络服务名或实际外部地址。前端静态目录不保存业务数据库，备份由后端和基础设施负责。

新建版本 `POST /api/prototype-hub/projects/{projectId}/versions` 和上传修订 `PUT /api/prototype-hub/versions/{id}` 的路径允许 512 MiB 请求体，容纳默认 500 MiB 文件及 multipart 元数据。其他 API 保持 500 MiB。逐层核对代理限额、上游路径、查询参数和主机名解析。验收时用两条路径分别验证 499 MiB、500 MiB 与超出文件上限 1 字节的样本，确认后端仍拒绝超限文件，失败时不改变版本用量。

恢复验收应同时检查备份前的评审身份、邀请、文字线程及相关回执是否保留原归属、期限和撤销状态，公开页面不能显示内部备注及其数量、时间或版本变化。前端静态目录或浏览器存储不能代替后端九张评审表、数据库回执、配置密钥和文件的联合备份；恢复后仍使用精确受信Origin及原Cookie路径，不通过放宽CORS或延长身份期限兼容旧授权。

配套独立进程工具先检查备份前数据在新数据库与新文件根中的持久性，再用恢复后的JAR和实际前端进行浏览器联验。浏览器新建邀请、通过本地验证码并提交文字反馈，只证明该恢复服务的功能可用；不能单独作为原数据恢复成功的依据。自动化仅使用隔离本地SMTP，不向真实邮箱发送测试邮件；完整恢复结论取决于本次进程报告，不能据此承诺外部邮件服务、其他浏览器或目标生产部署已验。

原型资源保留sandbox隔离，由后端设置所需CORS；不要为修复模块加载而给全站重复增加通配CORS头或allow-same-origin。部署候选应实际验证模块/Fetch资源、分享、Inspect与复杂原型支持范围。

Nginx 仅对以下原型运行资源省略自身添加的 `X-Frame-Options`，避免 `SAMEORIGIN` 阻止沙箱中的嵌套页面。

- 内部预览 `/api/prototype-hub/runtime/{versionId}/{previewKey}/...`
- 公开分享 `/api/prototype-hub/public/shares/{token}/{accessKey}/revisions/{revisionId}/runtime/...`
- 兼容旧分享路径 `/api/prototype-hub/public/shares/{token}/{accessKey}/runtime/...`

分享外壳、管理页面和其他 API 继续使用 `SAMEORIGIN`。外层网关或 CDN 应沿用相同规则，保留后端的 CSP sandbox 响应头。验收时在分享页打开包含内联框架的原型，确认子页面实际显示。Axure 原生父子页面的 DOM 访问仍受沙箱限制。

日志避免记录完整分享/预览URL、请求认证头和Referer中的密钥；审查Nginx/CDN/错误日志。默认素材和页面截图不构成客户内容公开许可，安全问题私密提交。

浏览器功能依赖ES Modules、localStorage、postMessage、Blob和Canvas等。跨浏览器/移动兼容以实际版本回归为准，不自动承诺完整矩阵。见[发布指南](RELEASE.md)。
