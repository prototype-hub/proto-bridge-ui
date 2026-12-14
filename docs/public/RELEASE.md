# 源码与前端发行指南

## 许可证与分发边界

项目有权授予的原创贡献采用 [Apache-2.0](../../LICENSE)，允许商业使用、修改和闭源分发，但须遵守适用的许可证、版权/NOTICE 保留、修改标记和专利条款；许可证不授予商标使用权。第三方组件保持各自许可，不可用项目许可证覆盖。详情以[官方完整条款](https://www.apache.org/licenses/LICENSE-2.0)为准。

源码权属、雇主/贡献者授权与参考实现的可分发范围由维护者核实；项目选择许可证不替代这些事实确认。用户/客户上传内容也不自动归入项目许可。

## 公开源码导出

在仓库根目录执行：

```bash
python3 tools/export-source.py
# 或指定一个不存在、位于源目录外的新目录：
python3 tools/export-source.py --output /tmp/proto-source-review
```

以已复核的干净社区源码副本为输入。新增公开模块或文档时，须在 `open-source-export.json` 中逐项登记。允许递归的目录仍可能包含未跟踪文件，发布前按路径和 SHA-256 核对清单与候选源码的差异。

导出只选取 `open-source-export.json` 明确允许的源码、配置与公共文档，不依赖 `.git`。它拒绝符号链接、源目录内部/祖先输出位置及覆盖已有目录；不复制 `.env`、本地配置、运行数据、依赖/构建产物、IDE 文件、内部审计证据、截图或测试追踪。`SOURCE_MANIFEST.json` 记录每个文件的 SHA256 和大小，并记录有限敏感模式扫描的范围。

导出前后均检查敏感模式，并递归校验全部选中文档的本地链接已选入导出。扫描并不证明无所有秘密/无漏洞/已完成权属核实；正式公开前仍需人工审阅清单与实际文件。若引入旧 Git 历史，需要额外审查完整历史；不要将旧 `.git` 或本地目录整包上传。

## 生产构建与第三方声明

```bash
pnpm typecheck
pnpm verify
pnpm test:release
pnpm test:unit
pnpm build
# 正式分发构建产物前，执行严格许可门禁：
pnpm licenses:release
```

构建生成 `dist/THIRD_PARTY_NOTICES.txt` 完整许可文本及 `dist/third-party-manifest.json`，Docker 复制 dist 时一并提供。该清单覆盖运行依赖解析闭包，可能大于实际浏览器 bundle；缺少必要许可文本应使构建失败，不用 SPDX 标签替代全文和版权声明。

工具分别检查许可证全文和附属声明：依赖须提供 `LICENSE`、`LICENCE`、`COPYING` 等主许可证文件，或匹配精确版本、许可声明及 SHA256 的已核查补充文本；仅有 `NOTICE` 或第三方声明文件不能替代许可证全文。附属声明按原文一并保留，简短版权声明不受主许可证文本的完整性长度检查影响。材料收集通过不等于权属或发行合规已获批准，待审补充仍由严格许可门禁阻断。

`agent-base@6.0.2` 与 `https-proxy-agent@5.0.1` 将完整 MIT 文本放在 README 的 License 段，已按 npm `gitHead` 对应的官方提交核对原文，并在 `third-party/supplements.json` 记录精确版本、来源和 SHA256；新增版本缺少许可文本仍会失败，不自动套用旧版本例外。

安装须使用 `packageManager` 固定的 pnpm 9.15.9；旧版 9.0.6 不支持依赖移除覆盖。生产依赖仅移除 `ant-design-vue@4.2.6>dom-scroll-into-view` 这条未使用的声明依赖边：该版本发布包的代码无此引用，全新冻结安装、生产构建及实际控件流程仍须验证。许可清单和 SBOM 的生产闭包只接受根配置中精确“父包名@版本>子包名”的显式移除，其他缺失的必要依赖继续报错；升级父包后不得自动沿用该例外。

从同一冻结安装环境运行 `pnpm sbom`，重新生成 `docs/sbom.json` 和 `docs/dependency-licenses.json`。按名称和精确版本核对所有直接运行依赖与实际依赖闭包，并核对本次构建的许可全文和清单。依赖覆盖还包括下文的测试工具例外。

`pnpm sbom` 是当前安装环境清单，不能证明所有目标平台可选包、实际bundle或许可证义务均已核对；发布时结合 lock、实际产物与完整文本审查。默认素材来源见 [素材说明](../ASSET_PROVENANCE.md)，外部品牌/上传内容由其提供者确认权利。

## 依赖漏洞复核

```bash
pnpm audit:dependencies
```

此命令固定使用 npm 官方 registry 和 `packageManager` 声明的 pnpm 9 版本，分别执行生产闭包和全部依赖审计，不设置忽略清单、严重性过滤或“忽略未修复”选项。它在仓库之外的私有临时目录中只复制 `package.json` 和锁文件，使用最小子进程环境、自有空 user/global npmrc，避免 `NODE_ENV`、`npm_config_production` 或本机 npmrc 将全部审计静默缩为生产范围；非空 `pnpm.auditConfig.ignoreCves` 会直接被拒绝。两个范围都会执行；完整原始 JSON 与收据位于 `node_modules/.cache/prototype-hub-audit/current/`，目录权限为 0700、报告为 0600，包含告警路径，不能随源码公开。

退出码 0 表示两个范围均完成且无命中，1 表示至少一个范围有命中，2 表示网络、工具、报告格式或输入一致性失败。开始新扫描即撤销旧收据；只有两个报告均完整且 `package.json`、锁文件在扫描期间未改变，才原子发布新的一组报告。收据记录时间、官方 registry、Node/pnpm 版本及两份输入的 SHA-256；即使生产范围无命中，全部依赖有告警仍然返回 1，不把它合并成“通过”。

命令超时即判定该次审计未完成，即使子进程处理终止信号后输出合法报告并以 0 退出，也不发布成功收据。工具仍等待自有子进程关闭；终止后 2 秒未退出则升级为 SIGKILL，随后清理本次临时输入和缓存锁。

发行时重新扫描并核对收据输入摘要，后续源码或锁文件发生变化后旧收据不再适用。网络失败不复用旧报告，进程重叠会拒绝第二次扫描。SIGINT/SIGTERM 会终止并等待本次子进程退出，清理临时输入和缓存锁，分别退出 130/143；不会留下可复用的成功收据。若进程被 SIGKILL 或机器断电等不可捕获地终止，查看固定缓存 `.running/owner.json` 的 PID 和临时目录，先确认该次进程与子进程均已结束，再人工移除该次自有临时目录及缓存锁，不按锁年龄强抢活跃实例，也不复用旧结果。`verify` 检查来源、敏感模式和许可资料，不代替在线漏洞扫描。

2026-10-21 针对当前锁文件的复核已消除生产闭包和 Critical 命中：Axios 升至 1.20.0、Vue 升至 3.5.42、Vite 保持 6 系列并升至 6.4.4；Vitest 按[官方迁移路径](https://v4.vitest.dev/guide/migration.html)升至 4.1.11，移除旧 `tinypool` 依赖，不使用跨主版本强制覆盖。

`eslint-plugin-vue` 已按[官方 10.11.1 依赖及 peer 声明](https://github.com/vuejs/eslint-plugin-vue/blob/v10.11.1/package.json)兼容升级，移除旧 `postcss-selector-parser@6.1.4`，由调用方正常解析到已修复的 7.1.7，不使用跨主版本强制覆盖。该变更只涉及开发工具，生产依赖与页面行为不变。

2026-11-01 在各自原主版本内将 Vue I18n 升至 11.4.14、Vite 升至 6.4.5、Vitest 升至 4.1.12，并固定传递依赖 `follow-redirects@1.16.2`、`fast-uri@3.1.9`。当次锁文件的官方审计为生产范围无命中、全部依赖有 3 项 Moderate；当次审计返回 1，不视为全部通过。

该次未清项如下，不能据此代替后续锁文件的重新审计：

- `minimatch@3.1.5` 和 `9.0.9`：[GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)，glob 分段放大可导致拒绝服务；公告修复版本从 11.0.1 开始，不能直接将当前调用方的不同主版本依赖强制覆盖为 11。
- `glob@10.5.0`：[GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4)，取消信号可能未及时停止文件遍历；公告修复版本从 14.0.2 开始，须由调用方兼容升级，不能用忽略项或跨主版本强制覆盖使审计变绿。

上述风险包当时仅沿开发工具进入依赖闭包。项目工具使用仓库维护的模式，但处理不可信源码或配置时仍须隔离；这项范围说明不是漏洞修复或运行时不可利用的证明。

2026-11-03 将 ESLint 升至受支持的 10.14.0、`@eslint/js` 升至 10.0.1、TypeScript ESLint 在 8 主版本内升至 8.72.1。开发环境要求同步为 Node.js `^22.13.0 || >=24.0.0`，pnpm 保持 9.15.9；ESLint 9 维护线已被官方标记为不再支持，继续升至该维护线不能解决此依赖门禁。

当前调用方仍声明受影响的 minimatch 范围，因此只对 `eslint@10.14.0`、`@eslint/config-array@0.23.5`、`@typescript-eslint/typescript-estree@8.72.1` 的子依赖固定为 `minimatch@11.0.1`。这些调用使用保留的 `Minimatch` 构造、`.pattern`、`.match(path, partial)` 和命名 `minimatch` 导出；对应发行回归覆盖目录遍历、隐藏文件、否定模式、忽略后重新纳入，以及实际 Vue/TypeScript 规则。覆盖限定到精确父版本，后续升级父包须重新核查接口和匹配行为，不自动扩大覆盖范围。

另移除 `@vue/test-utils@2.4.6>js-beautify` 这一未使用的安装依赖边：该固定版本的官方 CJS、ESM 与浏览器发布入口均已内联格式化实现，仍保留 `wrapper.html()`；发行回归实际挂载组件，核对 CJS/ESM 的原始及格式化 HTML。升级 Vue Test Utils 后须重新核对发布入口，不能沿用此固定版本例外。

针对新锁文件重新执行 npm 官方生产与全部依赖审计，两范围均无命中，命令返回 0；没有增加忽略项或严重性过滤。该结果仅代表检查时点和对应输入，不能替代后续发行时重新扫描，也不表示部署环境或全部供应链风险已经获准。

这些结果是检查时点的依赖记录，不涵盖镜像、部署代理或未来新增依赖，也不能代替维护者对正式发行风险的判断。

## 干净构建与真实后端验证

在新导出的源码目录执行 `pnpm install --frozen-lockfile` 与 `pnpm build`，不要复制原工作区的 `node_modules`、`dist` 或 `.env.local`。真实后端浏览器入口是 `pnpm test:e2e:live`（`playwright.live.config.ts`），与默认 Mock 测试隔离，使用不加载 `.env` 的专用配置预览生产 `dist`；由配套后端 `tools/verify-runtime.py` 的 `--frontend-dir` 参数提供随机隔离实例和临时账号，接线要求见[开发指南](DEVELOPMENT.md)。

记录实际产物、浏览器和样本范围。原创 HTML 多页样本通过不能证明全部 Axure 导出能力、生产 Nginx 或其他浏览器均兼容；不公开运行时账号、令牌、分享 URL、截图或追踪。运行检查与第三方许可、安全扫描及目标部署验收分别执行。

## 发行证据

每个候选在内部保留一份记录，列出参与仓库的提交 SHA、扩展装配方式、worker 版本、工具链和配置类别。关联源码清单、锁文件、dist 文件清单和配套 JAR的 SHA-256 及最终镜像摘要。分别记录 Mock、真实后端、目标环境的命令、时间、结果和未测项。输入变化后标明受影响的检查并重跑，记录中不写凭据或私有配置值。

## 手动发布门禁与兼容范围

- 运行类型、lint、verify、默认单元测试与生产构建；关键流程增加 Playwright，说明 Mock 与真实后端覆盖范围，不把定向通过写成全量通过。
- 在实际 Nginx 代理下核对 runtime `Origin: null`、模块/资源、分享与检查器，代理不重复增加 CORS 头；用安全隔离而非 `allow-same-origin` 维持边界。
- 普通逐菜单管理保留已有 owner；整树初始化/批量替换使用明确的单 owner 目标，混合 owner 或目标不明确时在请求前拒绝，避免部分替换及影响其他 owner 菜单。
- 复杂 Axure 原生父子 iframe 对象共享可能受 opaque sandbox 限制，播放器页名或初始目录选择可能缺失；不要宣称全部原生导出能力完全兼容。
- 使用当前漏洞库检查实际依赖和镜像，记录环境/时间；检查许可全文、目标架构、TLS、持久化与恢复。项目不预设远端 CI 或承诺旧扫描代表当前安全。
- 公开仓库前启用 [私密安全报告入口](../../SECURITY.md)，按贡献和来源说明处理权利；不发布有效分享/预览链接或内部截图。

参见 [开发指南](DEVELOPMENT.md)、[部署指南](DEPLOYMENT.md)、[CONTRIBUTING](../../CONTRIBUTING.md) 与 [来源审查](../OPEN_SOURCE_REVIEW.md)。
