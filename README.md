# 配置同步（WebDAV）

在多个 DSH 设备之间**手动**推送、拉取 profile 配置。传输走你自己的 WebDAV，不需要中继服务。

- 模型提供商 / 接管开关 / 预设注册表：按配置行同步
- 插件清单：按 `name@version` 安装、按需启停
- 本地路径插件（`link:` / `file:`）：默认不动，勾选后才上传包内容
- API 密钥：默认不同步，开启后仍需每次操作单独确认
- 当前版本 `0.4.3`；每个版本都有 tag，可钉死安装（见「按版本安装」）

## 同步什么

| 单元 | 真实来源 | 应用方式 |
|---|---|---|
| 模型提供商、接管开关、预设注册表 | profile patch 里各配置行（默认 `llm-pi-ai`、`dsh-llm-openai-completions`、`agent-preset-registry`，可扩充） | `configEditor` 写回 profile patch，HMR 生效 |
| 插件清单 | `pluginManager` 的已安装非官方 bundle | 按 `name@version` 安装、按需启停 |
| Agent 预设 | 预设是 bundle patch 里的 `@deepseek-ai/dsh-agent-preset` 行 | 随声明它的 bundle 一起同步 |
| 本地路径插件的内容 | `pluginManager` 记录的安装来源（`link:` / `file:` 或绝对目录），回退到 profile `package.json` | 默认**不**上传；每次推送单独勾选后才打包上传 |
| API 密钥（可选） | `$DSH_HOME/.credentials.yaml` 的 `refs` | 加密上传，二次确认后 `credentials.set` 写入 |

**不同步**：会话、附件、投影缓存、日志、workspace 路径、`node_modules`、窗口状态、OAuth/设备授权记录。

## 安装

### 桌面端

在 **Plugins → Add plugin** 里选本目录，或让 agent 调用 `plugin_manager install_bundle` 传绝对路径：

```sh
git clone https://github.com/IfTimeee/dsh-config-sync.git
```

### 按版本安装

git 依赖不会自动跟随分支，装哪一版要写清楚：

```bash
dsh plugin --profile <profile> add "git+https://github.com/IfTimeee/dsh-config-sync.git#v0.4.3" -w
```

`https://github.com/IfTimeee/dsh-config-sync` 和 `git+https://github.com/IfTimeee/dsh-config-sync.git` 都能作为 spec，后者更明确。已装旧版时若提示 `Already up to date`，先 `remove` 再 `add`。

### 没有 git 的设备

`pnpm pack` 打出的 `local-dsh-config-sync-<version>.tgz` 可以直接安装，或用 **Plugins → Add plugin** 选该 tgz。注意 tgz 安装**同样需要 pnpm**（见「安装报错」）。

装好后配置行 `dsh-config-sync` 自动出现，4 个 `config_sync_*` 工具即可调用。

## 首次配置

1. 在 `$DSH_HOME/.credentials.yaml` 的 `refs` 下写入两个引用（不要让口令经过对话或工具参数）：

```yaml
refs:
  DSH_SYNC_WEBDAV_PASSWORD: 你的 WebDAV 应用密码
  DSH_SYNC_PASSPHRASE: 至少 8 位的同步口令（加密密钥文件用）
```

2. 告诉插件账号：

```
config_sync_configure({ baseUrl: "https://dav.example.com/dav", username: "you" })
```

3. `config_sync_status` 确认口令、远端和本地清单都被读到。

## 设置页

装好并激活后，设置面板里会出现独立一页 **配置同步**（在「Agent 预设」之后、「桌面端」之前），从上到下四张卡片：

### 连接

WebDAV 地址（整行）、用户名 / 远端目录（两列）、设备名 / 「允许同步 API 密钥」（两列）。点 **保存连接** 写进插件自己的配置行（volatile 字段，不重启插件）；旁边的 `已保存` / `有未保存的改动` 说明当前状态。密钥与口令不写进配置，只引用 `refs` 名。

### 同步

**推送到远端** / **预览远端** / **应用到本机**。

- 顺序是强制的：**没预览过，「应用到本机」是禁用状态**。点「预览远端」读到计划后按钮才启用，并显示预览生成时间。
- **保存连接、推送、应用之后预览作废**，必须重新预览——不给你绕过计划直接改本机的路。
- 推送与应用都是两步：先弹确认卡片（列出会上传的本地插件、将改写的内容），再点 **确认上传并推送** / **确认应用** 才执行。
- 开启「允许同步 API 密钥」后，这里出现「本次操作包含密钥」的勾选。**两个勾选都打上才会真的写密钥**：主开关决定密钥参不参与同步，这个勾选决定本次操作是否执行；缺任一个，Host 侧直接拒绝或跳过。

### 本地插件内容

可收起（有内容时默认展开，没有可操作项时收起），标题右侧有 `刷新清单` 和 `收起/展开`。两组方向互不影响：

- **本机（推送方向）**：本机以本地路径安装的插件，显示文件数、大小、目录，以及远端是否已有其包内容。列表以 `pluginManager` 记录的安装来源为准（不只看 profile 的 `package.json`），所以从目录安装、或被 pnpm 改写过依赖写法的插件也能识别。**默认不勾选**，勾了才上传文件；取消勾选不会删除远端已有的包。
- **远端快照里的本地插件（应用方向）**：**点过「预览远端」之后才列出**，本机还没装也能看到。默认勾选，只作用于「应用到本机」；取消勾选即跳过。

### 最近一次结果

上一次动作的完整输出：计划、应用结果、pnpm 安装诊断（失败类型、退出码、日志路径、输出尾部）。标题右侧是时间。

**页脚**：`配置版本 · 密钥同步开关 · 地址 · Host x.y.z / 页面 x.y.z`。**两个版本必须一致**：浏览器刷新只换页面文件，Host 代码要重启 dsh 才换；不一致时卡片里会直接提示，远端插件列表也会因此是空的。

页面通过 `/config-sync` 这条只读资源路由调用 Host：请求必须带 `x-config-sync: 1` 或同源，且 `Sec-Fetch-Site` 为 `same-origin`；动作走查询参数（资源路由只应答 GET/HEAD，POST 会被 405）。未通过 DSH 连接校验的请求在路由前就被拒绝。

页面拿不到 `settings` Remote、桥接接口返回 403、或插件未激活时，页面会直接显示原因；四个工具仍然可用。

## 工具用法

```js
config_sync_status({ verbose: false })          // 设备 ID、WebDAV、本地清单、远端快照、上次结果
config_sync_configure({ baseUrl, username })     // 改插件自己的配置行
config_sync_push({ dryRun: true })               // 只生成快照到 $DSH_HOME/dsh-config-sync/last-push.json
config_sync_push({})                             // 上传 manifest-<deviceId>.json
config_sync_push({ confirmSecrets: true })       // 开启密钥同步时，确认本次上传包含密钥
config_sync_push({ includeLocalBundles: ["@local/dsh-companion"] })  // 单独同意上传某本地插件的包内容
config_sync_pull({})                             // 只出计划
config_sync_pull({ apply: true })                // 执行计划
config_sync_pull({ apply: true, confirmSecrets: true, installLocalBundles: true })
config_sync_pull({ apply: true, localBundles: ["@local/dsh-companion"] })  // 只装指定的本地插件
```

`config_sync_status` 还会报告：`插件版本`、`profile 目录`（package.json 是否存在）、`PATH 中的 pnpm`——排错时先看这三行。

## 安全模型

- **默认拒绝**：密钥不参与同步；开启后每次推送、每次写入都必须显式确认。
- **两步确认**：`includeSecrets` 主开关 + 每次操作的 `confirmSecrets`；任一缺失即拒绝。
- **本地插件内容默认不上传**：勾选谁才打包谁，取消勾选不删除远端已有包。
- **加密**：远端密钥文件用同步口令派生（scrypt + AES-256-GCM）加密，明文不离开本机。
- **凭据**：WebDAV 口令与同步口令只从 `credentials` 读取，不写进配置行，也不出现在快照里。

## 多设备流程

1. 每台设备各自装一次插件（插件不能同步自己，先有鸡还是先有蛋）。
2. 每台设备设各自的 `deviceLabel`，WebDAV 地址与口令引用保持一致。
3. 在一台机器上配好并推送，再到另一台预览 → 应用。
4. 推送只覆盖**本设备**的 `manifest-<deviceId>.json`，不会动别人的快照；拉取默认取最新的一份，也可用 `fromDevice` 指定。

## 服务器（npm 安装的 dsh）

`npm i -g @deepseek-ai/dsh` 装出来的 CLI **不带 pnpm**，而 `dsh plugin` 就是把参数转发给 pnpm。所以：

```bash
node -v                  # dsh 0.2.2-rc.5 要求 >= 24.9
dsh --version
npm i -g pnpm@11         # 或 corepack enable pnpm
pnpm -v
```

装插件（`--profile` 按实际 profile 名，服务器上通常是 `web`）：

```bash
dsh plugin --profile web add "git+https://github.com/IfTimeee/dsh-config-sync.git#v0.4.3" -w
# 然后重启 dsh web —— Host 代码只在这一步加载
```

**重启是关键。** 浏览器 F5 只换页面文件；Host 端（工具与桥接）只有重启进程才会换。页脚 `Host x.y.z / 页面 x.y.z` 两个号一样才算更新到位。

写完 `~/.dsh/.credentials.yaml` 的两个 `refs`，再用 `config_sync_configure` 配地址。

## 安装报错

**`Command failed with ENOENT: spawn pnpm ENOENT`** —— 不是仓库的问题，是执行安装的那个进程环境里找不到 `pnpm`。有两种，很容易混：

- **你在 shell 里能跑 `pnpm -v`，但 `dsh web`（或桌面端进程）跑不起来**：那个进程的 `PATH` 里没有 pnpm 所在目录。失败提示会打印它实际使用的 `PATH` 与 `PNPM_HOME`，`config_sync_status` 也会显示 `PATH 中的 pnpm：<路径或未找到>`。把目录加进服务环境（systemd 用 `Environment=PATH=…`）或设 `PNPM_HOME`，然后**重启 dsh**。
- **机器上根本没装 pnpm**：`npm i -g pnpm@11` 或 `corepack enable pnpm`。

**dsh 和 pnpm 来自两个不同的 npm**：比如 pnpm 装在 `~/.npm-global/bin`、dsh 在 `/usr/local/bin`，或反过来。`which -a pnpm dsh` 看前缀是否一致；不一致时把 pnpm 的 bin 目录并进服务 `PATH`，或卸载后统一装到同一个前缀。

**`Already up to date` 但版本没变**：git spec 相同，pnpm 不会重新解析。先 `dsh plugin --profile <profile> remove @local/dsh-config-sync`，再用带 tag 的 spec 安装。

**`ERR_PNPM_UNEXPECTED_STORE` / `ERR_PNPM_TARBALL_URL_MISMATCH` 等**：pnpm 自己的问题，本插件会把 pnpm 的退出码、失败类型、日志路径和输出尾部一并打出来，按 DSH 给出的中文建议处理即可（日志在 `$DSH_HOME/profiles/<profile>/.plugin-manager/logs/operation-*/pnpm.log`）。

## 常见问题

**推送成功，但另一台预览里「本地插件」是空的** —— 远端归档需要上传端勾选了该插件才会写 `bundles/<name>.json`。看推送结果里有没有 `已上传 N 个文件`，以及远端磁盘上 `dsh-config-sync/bundles/` 目录。

**「应用到本机」点不动** —— 没预览，或保存连接/上次操作后预览已作废。先点「预览远端」。

**密钥显示「待写入」** —— 那是预览计划。应用时两个确认都打上就会出现 `密钥：N 个将写入本机`；没打上则显示 `待写入（应用前需再次确认密钥）`，应用结果里会明确写「已跳过」。

**页脚两个版本号不一致** —— Host 没重启。桌面端重启应用，服务器重启 `dsh web`。

**页面报 403** —— 桥接路由没注册（插件未激活）或请求不是同源/缺 `x-config-sync` 头。刷新页面；持续出现就看 `$DSH_HOME/dsh-config-sync/bridge.log` 里有没有 `bridge route registered`。

**推送/应用冲突** —— 每行配置带哈希与上次同步基线，两边都改过时标记冲突并跳过，先预览再决定。

## 已知边界

- 不自动升降级已安装 bundle 的版本，只报告差异。
- `configEditor` 只能改已存在的配置行；远端有、本地没有的行（通常是缺 bundle）只报告。
- 本地路径插件在目标设备上落到 `$DSH_HOME/dsh-config-sync/bundles/<name>/` 后按路径安装，绝对路径因设备而异；从哪台机器安装的，就以哪份副本为准。
- 自签证书尚未支持，请让系统信任该证书。
- 部分 nginx DAV 服务要求集合以尾斜杠创建（`MKCOL /dir/` 才有 201，不带斜杠返回 409）；插件创建目录时一律带尾斜杠，遇到 `405` 视为已存在。
- 同名 webdav 集合被多设备共用时，不要手工删 `bundles/` 或 `manifest-*.json`，否则另一台可能拿到半截快照。

## 本地自测

仓库自带一个最小 WebDAV 端点，用于在没有真实服务器时验证 push/pull：

```sh
node test/webdav-server.js        # 监听 http://127.0.0.1:8765
```

然后 `config_sync_configure({ baseUrl: "http://127.0.0.1:8765" })`，走一遍推送、预览与拉取。它只实现 MKCOL / PROPFIND / PUT / GET / DELETE，数据在内存里，进程结束即丢。

## 版本

`main` 上的代码即最新；每个发布点都有 annotated tag（`v0.1.1`、`v0.3.0` … `v0.4.3`），装哪个版本用哪个 tag 钉住。改动记录看 `git log`。

## 许可证

[MIT](LICENSE)
