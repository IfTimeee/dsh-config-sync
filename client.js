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

    const DICT = {
      zh: {
        navLabel: '配置同步',
        title: '配置同步（WebDAV）',
        subtitle: '手动把本机配置推送到 WebDAV，或从其他设备拉取。密钥默认不同步。',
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
      },
      en: {
        navLabel: 'Config sync',
        title: 'Config sync over WebDAV',
        subtitle: "Push this device's configuration to WebDAV, or pull another device's. Keys stay out unless enabled.",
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
      check: { display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '13px', marginTop: '10px' },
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

          React.useEffect(() => {
            void loadDescriptor()
            void loadStatus()
            const timer = setInterval(() => {
              void loadDescriptor()
              void loadStatus()
            }, 1500)
            return () => clearInterval(timer)
          }, [loadDescriptor, loadStatus])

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
          }, [form, t])

          const act = React.useCallback(
            async (action, extra = {}) => {
              setBusy(true)
              setError('')
              try {
                const body = await bridgeCall({ action, confirmSecrets: confirmed, ...extra })
                if (body?.status) setStatus(body.status)
                void loadStatus()
              } catch (cause) {
                const message = String(cause?.message ?? cause)
                setError(message.includes('403') ? t('noBridge') : message)
              } finally {
                setBusy(false)
              }
            },
            [confirmed, loadStatus, t],
          )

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

          const keysOn = form.includeSecrets
          const blocked = busy || (keysOn && !confirmed)

          return h(
            'div',
            { style: styles.page },
            h('h2', { style: styles.title }, t('title')),
            h('p', { style: styles.subtitle }, t('subtitle')),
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
            h(
              'div',
              { style: styles.field },
              h('label', { style: styles.label }, t('deviceLabel')),
              h('input', { style: styles.input, value: form.deviceLabel, onChange: setField('deviceLabel') }),
            ),
            h(
              'label',
              { style: styles.check },
              h('input', { type: 'checkbox', checked: form.includeSecrets, onChange: setField('includeSecrets') }),
              h(
                'span',
                null,
                h('strong', null, t('includeSecrets')),
                h('div', { style: styles.hint }, t('includeSecretsHint')),
              ),
            ),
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
              { style: styles.row },
              h('button', { style: styles.primary, disabled: busy, onClick: runSave }, busy ? t('busy') : t('save')),
              h('button', { style: styles.button, disabled: blocked, onClick: () => act('push') }, t('push')),
              h('button', { style: styles.button, disabled: blocked, onClick: () => act('pull') }, t('pullPreview')),
              h('button', { style: styles.button, disabled: blocked, onClick: () => act('pull-apply') }, t('apply')),
            ),
            error ? h('div', { style: styles.error }, error) : null,
            h(
              'div',
              { style: styles.card },
              h('div', { style: { fontWeight: 600, marginBottom: '6px' } }, t('status')),
              status
                ? h(
                    'div',
                    null,
                    h(
                      'div',
                      { style: { color: tone(status.kind) } },
                      status.kind === 'running' ? t('running') : status.kind === 'idle' ? '' : null,
                    ),
                    h('div', null, String(status.text ?? '')),
                    status.at ? h('div', { style: styles.meta }, new Date(status.at).toLocaleString()) : null,
                  )
                : h('div', { style: styles.hint }, t('noStatus')),
            ),
            descriptor
              ? h(
                  'div',
                  { style: styles.meta },
                  `${t('revision')} ${descriptor.revision} · ${keysOn ? t('keysOn') : t('keysOff')} · ${
                    form.baseUrl || t('empty')
                  }`,
                )
              : null,
            h('div', { style: styles.note }, t('credentials')),
            h('div', { style: styles.note }, t('previewHint')),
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
