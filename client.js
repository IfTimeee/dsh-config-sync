/**
 * Settings page for the WebDAV config-sync plugin.
 *
 * Configuration is read and written through the settings Remote on the plugin's
 * volatile config row. Actions (push / preview / apply) run over the plugin's
 * token-guarded Host bridge, because Host configuration writes are refused
 * inside a plugin's own activation context.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-config-sync',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'dsh-config-sync'
    const BRIDGE = '/config-sync'
    // Must move together with the Host half: a browser refresh reloads this
    // file while the Host code keeps running until dsh restarts, and the two
    // versions can disagree about what the bridge answers.
    const CLIENT_VERSION = '0.4.3'

    const DICT = {
      zh: {
        navLabel: '配置同步',
        title: '配置同步（WebDAV）',
        subtitle: '手动把本机配置推送到 WebDAV，或从其他设备拉取。密钥默认不同步，本地路径插件的内容也不会自动上传。',
        endpoint: 'WebDAV 地址',
        username: '用户名',
        rootPath: '远端目录',
        deviceLabel: '设备名',
        includeSecrets: '允许同步 API 密钥',
        includeSecretsHint: '开启后每次推送或应用仍需勾选确认；口令写在 $DSH_HOME/.credentials.yaml。',
        save: '保存连接',
        push: '推送到远端',
        pullPreview: '预览远端',
        apply: '应用到本机',
        confirmKeys: '本次操作包含密钥（我已确认）',
        status: '最近一次结果',
        noStatus: '还没有执行记录。',
        running: '执行中…',
        saved: '已保存',
        noRemote: '当前页面拿不到 settings Remote，无法读写插件配置。',
        noBridge: '页面访问本地桥接接口被拒绝（HTTP 403）。请刷新页面；若持续出现，说明路由没有注册上。',
        missing: '插件配置行还没挂载（插件未激活）。',
        busy: '正在执行，请稍候…',
        empty: '未配置',
        revision: '配置版本',
        keysOn: '密钥同步已开启',
        keysOff: '密钥同步已关闭',
        credentials: '口令与密钥保存在 $DSH_HOME/.credentials.yaml 的 refs 下，不写进配置文件。',
        previewHint: '先预览再应用：应用会改写配置行并可能安装插件。',
        saveFirst: '先保存连接，再执行同步。',
        localTitle: '本地插件内容',
        localHint:
          '两个方向互不影响：上面「本机」勾的是本次推送要上传的文件，下面「远端」勾的是应用到本机时要安装的插件。',
        connectionSection: '连接',
        syncSection: '同步',
        previewFirst: '先点「预览远端」看清会改哪些配置，之后「应用到本机」才会启用。',
        previewReady: '预览已就绪，生成于',
        unsaved: '有未保存的改动',
        collapse: '收起',
        expand: '展开',
        collapsedHint: '已收起：本机没有可推送的本地插件，远端也没有可安装的归档。',
        localEmpty: '本机没有以本地路径安装的插件。',
        localGroup: '本机（推送方向）',
        remoteGroup: '远端快照里的本地插件（应用方向）',
        remoteEmpty: '远端没有已上传的本地插件包。',
        remotePreviewFirst: '先点「预览远端」，这里才会列出这次可以安装的本地插件。',
        remoteInstallable: '应用时可安装',
        remoteNoArchive: '缺归档',
        remoteFrom: '来自',
        localUploaded: '远端已有内容',
        localMissing: '目录不存在',
        localTooLarge: '超过大小上限',
        refresh: '刷新清单',
        files: '个文件',
        pushConfirmTitle: '确认推送',
        pushConfirmBody: '推送会覆盖远端快照（配置行、插件清单、预设）。以下本地插件内容将一并上传：',
        pushConfirmEmpty: '本次不含本地插件内容。',
        applyConfirmTitle: '确认应用',
        applyConfirmBody: '应用会改写本机配置行，并可能安装、启用或禁用插件。',
        applyNoLocal: '远端没有已上传的本地插件内容。',
        installLocal: '同时从远端安装本地插件内容',
        applyLocalList: '将从远端安装这些本地插件内容：',
        confirmPush: '确认上传并推送',
        confirmApply: '确认应用',
        cancel: '取消',
        remoteListError: '远端清单读取失败：',
        hostStale:
          'Host 端插件版本与页面不一致，Host 还没加载新代码：重启 dsh（桌面端重启应用，服务器重启 dsh web），只刷新页面不会生效。',
      },
      en: {
        navLabel: 'Config sync',
        title: 'Config sync over WebDAV',
        subtitle: "Push this device's configuration to WebDAV, or pull another device's. Keys stay out unless enabled, and local-path plugin contents are never uploaded on their own.",
        endpoint: 'WebDAV endpoint',
        username: 'User name',
        rootPath: 'Remote folder',
        deviceLabel: 'Device label',
        includeSecrets: 'Allow syncing API keys',
        includeSecretsHint: 'Each push or apply still needs an explicit confirmation. The passphrase lives in $DSH_HOME/.credentials.yaml.',
        save: 'Save connection',
        push: 'Push to remote',
        pullPreview: 'Preview remote',
        apply: 'Apply locally',
        confirmKeys: 'This action includes keys (confirmed)',
        status: 'Last result',
        noStatus: 'Nothing has run yet.',
        running: 'Running…',
        saved: 'Saved',
        noRemote: 'This page cannot reach the settings Remote, so the plugin configuration is unavailable.',
        noBridge: 'The local bridge refused the page (HTTP 403). Refresh the page; if it persists, the route is not registered.',
        missing: 'The plugin config row is not mounted (plugin inactive).',
        busy: 'Working, please wait…',
        empty: 'not configured',
        revision: 'Config revision',
        keysOn: 'Key sync is on',
        keysOff: 'Key sync is off',
        credentials: 'Passwords and keys live in refs of $DSH_HOME/.credentials.yaml, never in the config file.',
        previewHint: 'Preview first: applying rewrites config rows and may install plugins.',
        saveFirst: 'Save the connection before syncing.',
        localTitle: 'Local-path plugins',
        localHint:
          'Two independent directions: the group above picks files to upload with the next push, the group below picks plugins to install when applying.',
        connectionSection: 'Connection',
        syncSection: 'Sync',
        previewFirst: 'Preview the remote first; Apply locally stays disabled until a plan has been read.',
        previewReady: 'Preview ready, generated at',
        unsaved: 'Unsaved changes',
        collapse: 'Collapse',
        expand: 'Expand',
        collapsedHint: 'Collapsed: nothing to upload here and no installable archive on the remote.',
        localEmpty: 'This device has no local-path plugins.',
        localGroup: 'This device (push direction)',
        remoteGroup: 'Local-path plugins in the remote snapshot (apply direction)',
        remoteEmpty: 'The remote has no uploaded local plugin archives.',
        remotePreviewFirst: 'Preview the remote first; the installable local plugins are listed after that.',
        remoteInstallable: 'installable on apply',
        remoteNoArchive: 'archive missing',
        remoteFrom: 'from',
        localUploaded: 'already on remote',
        localMissing: 'path missing',
        localTooLarge: 'over size limit',
        refresh: 'Refresh list',
        files: 'files',
        pushConfirmTitle: 'Confirm push',
        pushConfirmBody: 'The push overwrites the remote snapshot (config rows, plugin list, presets). These local plugin contents will be uploaded too:',
        pushConfirmEmpty: 'No local plugin contents are included.',
        applyConfirmTitle: 'Confirm apply',
        applyConfirmBody: 'Applying rewrites local config rows and may install, enable, or disable plugins.',
        applyNoLocal: 'The remote has no uploaded local plugin contents.',
        installLocal: 'Also install local plugin contents from the remote',
        applyLocalList: 'These local plugin contents will be installed from the remote:',
        confirmPush: 'Upload and push',
        confirmApply: 'Apply now',
        cancel: 'Cancel',
        remoteListError: 'Reading the remote listing failed: ',
        hostStale:
          'The Host half runs a different plugin version than this page: restart dsh (the app on desktop, dsh web on a server). Refreshing the page alone does not reload Host code.',
      },
    }

    function bindText(ctx) {
      try {
        ctx.locale.register('config-sync', 'zh', DICT.zh)
        ctx.locale.register('config-sync', 'en', DICT.en)
        return ctx.locale.bind('config-sync')
      } catch {
        const id = String(ctx.locale?.getLocale?.()?.id ?? 'zh')
        const dict = id.startsWith('zh') ? DICT.zh : DICT.en
        return (key) => dict[key] ?? key
      }
    }

    function resolveSettings(ctx) {
      // `remote.settings` is its own injected service; Remote calls answer an
      // `{ ok, value }` envelope instead of throwing.
      return ctx.remote?.settings
    }

    function unwrap(response, label) {
      if (response !== null && typeof response === 'object' && 'ok' in response) {
        if (response.ok === true) return response.value
        const message = response.error?.message ?? response.error?.code ?? `${label} refused`
        throw new Error(message)
      }
      return response
    }

    function bridgeUrl(params) {
      const url = new URL(BRIDGE, location.origin)
      for (const [key, value] of Object.entries(params ?? {})) {
        if (value === undefined || value === null || value === false) continue
        url.searchParams.set(key, value === true ? '1' : String(value))
      }
      return `${url.pathname}${url.search}`
    }

    async function bridgeCall(params) {
      const response = await fetch(bridgeUrl(params), {
        headers: { accept: 'application/json', 'x-config-sync': '1' },
        cache: 'no-store',
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return response.json()
    }

    async function describeOwn(service) {
      // The settings controller answers `{ writable, hasDocument, namespaces }`.
      const response = unwrap(await service.describe(), 'settings.describe')
      const namespaces = Array.isArray(response)
        ? response
        : Array.isArray(response?.namespaces)
          ? response.namespaces
          : []
      return namespaces.find((item) => item.ns === NS)
    }

    function formatBytes(bytes) {
      if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
      if (bytes < 1024) return `${bytes} B`
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
      return `${(bytes / 1024 / 1024).toFixed(1)} MB`
    }

    const styles = {
      page: { padding: '4px 0 32px', color: 'var(--dsw-alias-label-primary)', maxWidth: '760px' },
      title: { fontSize: '18px', fontWeight: 600, margin: '0 0 4px' },
      subtitle: { fontSize: '13px', color: 'var(--dsw-alias-label-secondary)', margin: '0 0 20px', lineHeight: 1.6 },
      field: { display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '14px' },
      label: { fontSize: '13px', fontWeight: 500 },
      hint: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' },
      input: {
        padding: '7px 10px',
        borderRadius: '8px',
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-layer-1)',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: '13px',
        outline: 'none',
      },
      row: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginTop: '18px' },
      button: {
        padding: '7px 14px',
        borderRadius: '8px',
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-layer-1)',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: '13px',
        cursor: 'pointer',
      },
      primary: {
        padding: '7px 14px',
        borderRadius: '8px',
        border: '1px solid var(--dsw-alias-brand-primary)',
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-brand-primary)',
        fontSize: '13px',
        fontWeight: 600,
        cursor: 'pointer',
      },
      danger: {
        padding: '7px 14px',
        borderRadius: '8px',
        border: '1px solid var(--dsw-alias-state-warn-primary)',
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-state-warn-primary)',
        fontSize: '13px',
        fontWeight: 600,
        cursor: 'pointer',
      },
      check: { display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '13px', marginTop: '10px' },
      checkInline: { display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '13px', marginTop: '2px' },
      panel: {
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: '10px',
        padding: '14px 16px',
        background: 'var(--dsw-alias-bg-layer-1)',
        marginTop: '14px',
      },
      cardTitle: { fontSize: '13px', fontWeight: 600, marginBottom: '12px' },
      grid2: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' },
      foot: {
        fontSize: '11px',
        color: 'var(--dsw-alias-label-secondary)',
        marginTop: '14px',
        lineHeight: 1.6,
      },
      card: {
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: '10px',
        padding: '12px 14px',
        background: 'var(--dsw-alias-bg-layer-1)',
        marginTop: '18px',
        fontSize: '13px',
        whiteSpace: 'pre-wrap',
        lineHeight: 1.6,
      },
      confirm: {
        border: '1px solid var(--dsw-alias-state-warn-primary)',
        borderRadius: '10px',
        padding: '12px 14px',
        background: 'var(--dsw-alias-bg-layer-1)',
        marginTop: '18px',
        fontSize: '13px',
        lineHeight: 1.6,
      },
      section: { marginTop: '26px', paddingTop: '18px', borderTop: '1px solid var(--dsw-alias-border-l1)' },
      sectionHead: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' },
      list: { display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '10px' },
      group: {
        fontSize: '12px',
        fontWeight: 600,
        color: 'var(--dsw-alias-label-secondary)',
        marginTop: '16px',
        marginBottom: '2px',
      },
      item: { display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '13px', padding: '4px 0' },
      badge: {
        display: 'inline-block',
        fontSize: '11px',
        lineHeight: '16px',
        padding: '0 6px',
        borderRadius: '999px',
        border: '1px solid var(--dsw-alias-border-l2)',
        color: 'var(--dsw-alias-label-secondary)',
        marginLeft: '6px',
        whiteSpace: 'nowrap',
      },
      note: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)', marginTop: '14px', lineHeight: 1.6 },
      error: { color: 'var(--dsw-alias-state-error-primary)', fontSize: '13px', marginTop: '10px' },
      meta: { fontSize: '12px', color: 'var(--dsw-alias-state-idle-primary)', marginTop: '8px' },
    }

    function tone(kind) {
      if (kind === 'ok') return 'var(--dsw-alias-state-success-primary)'
      if (kind === 'error') return 'var(--dsw-alias-state-error-primary)'
      if (kind === 'running') return 'var(--dsw-alias-state-warn-primary)'
      return 'var(--dsw-alias-label-secondary)'
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote.settings'],
      apply(ctx) {
        const t = bindText(ctx)
        const settings = () => resolveSettings(ctx)

        function Panel() {
          const [descriptor, setDescriptor] = React.useState(null)
          const [status, setStatus] = React.useState(null)
          const [error, setError] = React.useState('')
          const [busy, setBusy] = React.useState(false)
          const [dirty, setDirty] = React.useState(false)
          const [confirmed, setConfirmed] = React.useState(false)
          const [inventory, setInventory] = React.useState({ local: [], uploaded: [], remoteLocal: [], remoteError: '' })
          const [selected, setSelected] = React.useState({})
          const [applySelected, setApplySelected] = React.useState({})
          const [pending, setPending] = React.useState(null)
          const [previewAt, setPreviewAt] = React.useState(null)
          const [localOpen, setLocalOpen] = React.useState(null)
          const [form, setForm] = React.useState({
            baseUrl: '',
            username: '',
            rootPath: '/dsh-config-sync',
            deviceLabel: '',
            includeSecrets: false,
          })

          const loadDescriptor = React.useCallback(async () => {
            const service = settings()
            if (!service) {
              setError(t('noRemote'))
              return
            }
            try {
              const found = await describeOwn(service)
              if (!found) {
                setError(t('missing'))
                return
              }
              setError('')
              setDescriptor(found)
              setForm((current) =>
                dirty
                  ? current
                  : {
                      baseUrl: found.value?.baseUrl ?? '',
                      username: found.value?.username ?? '',
                      rootPath: found.value?.rootPath ?? '/dsh-config-sync',
                      deviceLabel: found.value?.deviceLabel ?? '',
                      includeSecrets: found.value?.includeSecrets === true,
                    },
              )
            } catch (cause) {
              setError(String(cause?.message ?? cause))
            }
          }, [dirty, t])

          const loadStatus = React.useCallback(async () => {
            try {
              const body = await bridgeCall({})
              if (body?.status) setStatus(body.status)
            } catch {
              // Keep the last known status when the bridge is briefly unavailable.
            }
          }, [])

          const loadInventory = React.useCallback(async () => {
            try {
              const body = await bridgeCall({ action: 'inventory' })
              if (body?.inventory) {
                const next = body.inventory
                setInventory(next)
                // Keep the operator's current ticks, but only for bundles that
                // still exist; a disappeared bundle must not stay selected.
                setSelected((current) => {
                  const kept = {}
                  for (const item of next.local ?? []) if (current[item.name] === true) kept[item.name] = true
                  return kept
                })
                // A remote archive is what the pushing device asked for, so
                // installing it starts ticked; an untick stays unticked.
                setApplySelected((current) => {
                  const kept = {}
                  for (const item of next.remoteLocal ?? []) {
                    if (item.archive === true) kept[item.name] = current[item.name] !== false
                  }
                  return kept
                })
              }
            } catch {
              // The bridge is polling; a transient failure keeps the old list.
            }
          }, [])

          React.useEffect(() => {
            void loadDescriptor()
            void loadStatus()
            void loadInventory()
            const timer = setInterval(() => {
              void loadDescriptor()
              void loadStatus()
            }, 1500)
            return () => clearInterval(timer)
          }, [loadDescriptor, loadInventory, loadStatus])

          const save = React.useCallback(async () => {
            const service = settings()
            if (!service) throw new Error(t('noRemote'))
            const found = await describeOwn(service)
            if (!found) throw new Error(t('missing'))
            unwrap(
              await service.mutate(
                NS,
                [
                  { op: 'set', path: ['baseUrl'], value: form.baseUrl },
                  { op: 'set', path: ['username'], value: form.username },
                  { op: 'set', path: ['rootPath'], value: form.rootPath || '/dsh-config-sync' },
                  { op: 'set', path: ['deviceLabel'], value: form.deviceLabel },
                  { op: 'set', path: ['includeSecrets'], value: form.includeSecrets },
                ],
                found.revision,
              ),
              'settings.mutate',
            )
            setDirty(false)
            // A saved endpoint or key switch makes any earlier preview stale.
            setPreviewAt(null)
            void loadInventory()
          }, [form, loadInventory, t])

          const act = React.useCallback(
            async (action, extra = {}) => {
              setBusy(true)
              setError('')
              try {
                const body = await bridgeCall({ action, confirmSecrets: confirmed, ...extra })
                if (body?.status) setStatus(body.status)
                return true
              } catch (cause) {
                const message = String(cause?.message ?? cause)
                setError(message.includes('403') ? t('noBridge') : message)
                return false
              } finally {
                setBusy(false)
              }
            },
            [confirmed, t],
          )

          const finish = React.useCallback(() => {
            setPending(null)
            setSelected({})
            setPreviewAt(null)
            void loadInventory()
            void loadStatus()
          }, [loadInventory, loadStatus])

          const runAction = async (action, extra) => {
            const ok = await act(action, extra)
            if (ok) finish()
          }

          const runSave = () => {
            setBusy(true)
            setError('')
            void save()
              .catch((cause) => setError(String(cause?.message ?? cause)))
              .finally(() => setBusy(false))
          }

          const setField = (key) => (event) => {
            setDirty(true)
            setForm((current) => ({
              ...current,
              [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value,
            }))
          }

          const localItems = Array.isArray(inventory.local) ? inventory.local : []
          const uploaded = Array.isArray(inventory.uploaded) ? inventory.uploaded : []
          const chosen = localItems.filter((item) => selected[item.name] === true && !item.missing && !item.tooLarge)
          // Applying installs what another device uploaded, which exists nowhere
          // in this device's own inventory until it is installed.
          const remoteLocal = Array.isArray(inventory.remoteLocal) ? inventory.remoteLocal : []
          const applyChosen = remoteLocal.filter((item) => item.archive === true && applySelected[item.name] !== false)
          const hostVersion = typeof inventory.hostVersion === 'string' ? inventory.hostVersion : null
          const hostStale = hostVersion !== CLIENT_VERSION
          // Collapsed until there is something to tick, so a fresh device does
          // not open on two empty lists.
          const showLocal =
            localOpen === null ? localItems.length > 0 || remoteLocal.length > 0 : localOpen
          const keysOn = form.includeSecrets
          const blocked = busy || (keysOn && !confirmed)

          const startPush = () => setPending('push')

          const startApply = () => {
            // Applying without reading the plan is what the operator must be
            // spared: the preview is the only place the plan is shown.
            if (previewAt === null) return
            setPending('apply')
          }

          const runPreview = async () => {
            const ok = await act('pull')
            if (ok) {
              setPreviewAt(Date.now())
              // The apply-direction list is only meaningful for the snapshot
              // the preview just read, so re-read it now.
              void loadInventory()
            }
          }

          const toggleLocal = (name) => () =>
            setSelected((current) => ({ ...current, [name]: current[name] !== true }))

          const toggleApplyLocal = (name) => () =>
            setApplySelected((current) => ({ ...current, [name]: current[name] === false }))

          const confirmPanel =
            pending === 'push'
              ? h(
                  'div',
                  { style: styles.confirm },
                  h('div', { style: { fontWeight: 600, marginBottom: '6px' } }, t('pushConfirmTitle')),
                  h('div', null, t('pushConfirmBody')),
                  h(
                    'div',
                    { style: { margin: '8px 0 0 0' } },
                    chosen.length === 0
                      ? h('div', { style: styles.hint }, t('pushConfirmEmpty'))
                      : h(
                          'ul',
                          { style: { margin: '0', paddingLeft: '20px' } },
                          chosen.map((item) =>
                            h('li', { key: item.name }, `${item.name} · ${item.fileCount} ${t('files')} · ${formatBytes(item.bytes)}`),
                          ),
                        ),
                  ),
                  h(
                    'div',
                    { style: styles.row },
                    h(
                      'button',
                      {
                        style: styles.danger,
                        disabled: busy,
                        onClick: () => void runAction('push', { localBundles: chosen.map((item) => item.name).join(',') }),
                      },
                      t('confirmPush'),
                    ),
                    h('button', { style: styles.button, disabled: busy, onClick: () => setPending(null) }, t('cancel')),
                  ),
                )
              : pending === 'apply'
                ? h(
                    'div',
                    { style: styles.confirm },
                    h('div', { style: { fontWeight: 600, marginBottom: '6px' } }, t('applyConfirmTitle')),
                    h('div', null, t('applyConfirmBody')),
                    h(
                      'div',
                      { style: { margin: '8px 0 0 0' } },
                      applyChosen.length === 0
                        ? h('div', { style: styles.hint }, t('applyNoLocal'))
                        : h(
                            'div',
                            null,
                            h('div', { style: styles.hint }, t('applyLocalList')),
                            h(
                              'ul',
                              { style: { margin: '0', paddingLeft: '20px' } },
                              applyChosen.map((item) =>
                                h('li', { key: item.name }, `${item.name}${item.version ? ` ${item.version}` : ''}`),
                              ),
                            ),
                          ),
                    ),
                    h(
                      'div',
                      { style: styles.row },
                      h(
                        'button',
                        {
                          style: styles.danger,
                          disabled: busy,
                          onClick: () =>
                            void runAction('pull-apply', {
                              installLocalBundles: applyChosen.length > 0,
                              localBundles: applyChosen.map((item) => item.name).join(','),
                            }),
                        },
                        t('confirmApply'),
                      ),
                      h('button', { style: styles.button, disabled: busy, onClick: () => setPending(null) }, t('cancel')),
                    ),
                  )
                : null

          return h(
            'div',
            { style: styles.page },
            h('h2', { style: styles.title }, t('title')),
            h('p', { style: styles.subtitle }, t('subtitle')),

            // ------------------------------------------------------------ 连接
            h(
              'div',
              { style: styles.panel },
              h('div', { style: styles.cardTitle }, t('connectionSection')),
              h(
                'div',
                { style: styles.field },
                h('label', { style: styles.label }, t('endpoint')),
                h('input', {
                  style: styles.input,
                  value: form.baseUrl,
                  placeholder: 'https://webdav.example.com',
                  onChange: setField('baseUrl'),
                }),
              ),
              h(
                'div',
                { style: styles.grid2 },
                h(
                  'div',
                  { style: styles.field },
                  h('label', { style: styles.label }, t('username')),
                  h('input', { style: styles.input, value: form.username, onChange: setField('username') }),
                ),
                h(
                  'div',
                  { style: styles.field },
                  h('label', { style: styles.label }, t('rootPath')),
                  h('input', {
                    style: styles.input,
                    value: form.rootPath,
                    placeholder: '/dsh-config-sync',
                    onChange: setField('rootPath'),
                  }),
                ),
              ),
              h(
                'div',
                { style: styles.grid2 },
                h(
                  'div',
                  { style: styles.field },
                  h('label', { style: styles.label }, t('deviceLabel')),
                  h('input', { style: styles.input, value: form.deviceLabel, onChange: setField('deviceLabel') }),
                ),
                h(
                  'label',
                  { style: styles.checkInline },
                  h('input', { type: 'checkbox', checked: form.includeSecrets, onChange: setField('includeSecrets') }),
                  h('span', null, t('includeSecrets'), h('div', { style: styles.hint }, t('includeSecretsHint'))),
                ),
              ),
              h(
                'div',
                { style: styles.row, marginTop: '4px' },
                h('button', { style: styles.primary, disabled: busy, onClick: runSave }, busy ? t('busy') : t('save')),
                h('span', { style: styles.hint }, dirty ? t('unsaved') : t('saved')),
              ),
            ),

            // ------------------------------------------------------------ 同步
            h(
              'div',
              { style: styles.panel },
              h('div', { style: styles.cardTitle }, t('syncSection')),
              keysOn
                ? h(
                    'label',
                    { style: styles.check },
                    h('input', {
                      type: 'checkbox',
                      checked: confirmed,
                      onChange: (event) => setConfirmed(event.target.checked),
                    }),
                    h('span', null, t('confirmKeys')),
                  )
                : null,
              h(
                'div',
                { style: styles.row, marginTop: '4px' },
                h('button', { style: styles.button, disabled: blocked, onClick: startPush }, t('push')),
                h(
                  'button',
                  { style: styles.button, disabled: blocked, onClick: () => void runPreview() },
                  t('pullPreview'),
                ),
                h(
                  'button',
                  {
                    style: previewAt === null ? styles.button : styles.primary,
                    disabled: blocked || previewAt === null,
                    onClick: startApply,
                  },
                  t('apply'),
                ),
              ),
              h(
                'div',
                { style: styles.hint, marginTop: '10px' },
                previewAt === null
                  ? t('previewFirst')
                  : `${t('previewReady')} ${new Date(previewAt).toLocaleTimeString()}`,
              ),
              error ? h('div', { style: styles.error }, error) : null,
              confirmPanel,
            ),
            h(
              'div',
              { style: styles.panel },
              h(
                'div',
                { style: styles.sectionHead },
                h(
                  'div',
                  { style: { ...styles.cardTitle, marginBottom: '0' } },
                  t('localTitle'),
                  chosen.length > 0 ? h('span', { style: styles.badge }, `${chosen.length}`) : null,
                ),
                h(
                  'div',
                  { style: { display: 'flex', gap: '8px' } },
                  h('button', { style: styles.button, disabled: busy, onClick: () => void loadInventory() }, t('refresh')),
                  h(
                    'button',
                    { style: styles.button, onClick: () => setLocalOpen(!showLocal) },
                    showLocal ? t('collapse') : t('expand'),
                  ),
                ),
              ),
              hostStale
                ? h(
                    'div',
                    { style: styles.error },
                    `${t('hostStale')}（Host ${hostVersion ?? '未知'} / 页面 ${CLIENT_VERSION}）`,
                  )
                : null,
              showLocal
                ? h(
                    React.Fragment,
                    null,
                    h('div', { style: styles.note, marginTop: '10px' }, t('localHint')),
                    h('div', { style: styles.group }, t('localGroup')),
                    localItems.length === 0
                      ? h('div', { style: styles.note }, t('localEmpty'))
                      : h(
                          'div',
                          { style: styles.list },
                          localItems.map((item) =>
                            h(
                              'label',
                              { key: item.name, style: styles.item },
                              h('input', {
                                type: 'checkbox',
                                checked: selected[item.name] === true,
                                disabled: busy || item.missing === true || item.tooLarge === true,
                                onChange: toggleLocal(item.name),
                              }),
                              h(
                                'span',
                                null,
                                h('span', { style: { fontWeight: 500 } }, item.name),
                                item.version ? h('span', { style: styles.hint }, ` ${item.version}`) : null,
                                uploaded.includes(item.name) ? h('span', { style: styles.badge }, t('localUploaded')) : null,
                                item.missing === true ? h('span', { style: styles.badge }, t('localMissing')) : null,
                                item.tooLarge === true ? h('span', { style: styles.badge }, t('localTooLarge')) : null,
                                h(
                                  'div',
                                  { style: styles.hint },
                                  item.missing === true
                                    ? item.dir
                                    : `${item.fileCount} ${t('files')} · ${formatBytes(item.bytes)} · ${item.dir}`,
                                ),
                              ),
                            ),
                          ),
                        ),
                    h('div', { style: styles.group }, t('remoteGroup')),
                    previewAt === null
                      ? h('div', { style: styles.note }, t('remotePreviewFirst'))
                      : remoteLocal.length === 0
                        ? h('div', { style: styles.note }, t('remoteEmpty'))
                        : h(
                          'div',
                          { style: styles.list },
                          remoteLocal.map((item) =>
                            h(
                              'label',
                              { key: `remote:${item.name}`, style: styles.item },
                              h('input', {
                                type: 'checkbox',
                                checked: item.archive === true && applySelected[item.name] !== false,
                                disabled: busy || item.archive !== true,
                                onChange: toggleApplyLocal(item.name),
                              }),
                              h(
                                'span',
                                null,
                                h('span', { style: { fontWeight: 500 } }, item.name),
                                item.version ? h('span', { style: styles.hint }, ` ${item.version}`) : null,
                                item.archive === true
                                  ? h('span', { style: styles.badge }, t('remoteInstallable'))
                                  : h('span', { style: styles.badge }, t('remoteNoArchive')),
                                h(
                                  'div',
                                  { style: styles.hint },
                                  [item.deviceId ? `${t('remoteFrom')} ${item.deviceId}` : '', item.createdAt ? new Date(item.createdAt).toLocaleString() : '']
                                    .filter(Boolean)
                                    .join(' · '),
                                ),
                              ),
                            ),
                          ),
                        ),
                    inventory.remoteError
                      ? h('div', { style: styles.error }, `${t('remoteListError')}${inventory.remoteError}`)
                      : null,
                  )
                : h('div', { style: styles.hint, marginTop: '10px' }, t('collapsedHint')),
            ),
            h(
              'div',
              { style: styles.card },
              h(
                'div',
                { style: styles.cardTitle },
                t('status'),
                status?.at ? h('span', { style: styles.hint }, ` ${new Date(status.at).toLocaleString()}`) : null,
              ),
              status
                ? h(
                    'div',
                    null,
                    status.kind === 'running' ? h('div', { style: { color: tone('running') } }, t('running')) : null,
                    h('div', null, String(status.text ?? '')),
                  )
                : h('div', { style: styles.hint }, t('noStatus')),
            ),
            h(
              'div',
              { style: styles.foot },
              `${descriptor ? `${t('revision')} ${descriptor.revision} · ` : ''}${keysOn ? t('keysOn') : t('keysOff')} · ${
                form.baseUrl || t('empty')
              } · Host ${hostVersion ?? '?'} / 页面 ${CLIENT_VERSION}`,
            ),
            h('div', { style: styles.foot }, t('credentials')),
          )
        }

        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id: 'config-sync',
              order: 60,
              label: () => t('navLabel'),
            },
            Panel,
          ),
        )
      },
    }
  },
})
