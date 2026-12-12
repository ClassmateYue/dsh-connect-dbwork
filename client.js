window.__ModuleLoader__.load({
	id: 'dsh-connect-dbwork',
	factory: (require) => {
		const React = require('react')
		const ReactDOM = require('react-dom')

		const h = React.createElement

		/* ------------------------------------------------------------------ *
		 * Strings
		 *
		 * Kept inline rather than fetched: the settings section renders before
		 * any request could complete, and a missing dictionary must never blank
		 * the page.
		 * ------------------------------------------------------------------ */

		const STRINGS = {
			zh: {
				'title': '豆包工作',
				'tab.account': '账号',
				'tab.models': '模型',
				'tab.config': '配置',
				'account.intro': '从本机豆包客户端读取登录态，或者粘贴一次 Cookie。插件只读，不会改动客户端。',
				'account.importDesktop': '从本机豆包读取',
				'account.importCookie': '粘贴 Cookie 登录',
				'account.cookieHint': '在已登录的 www.doubao.com 页面里复制 Cookie 请求头即可，至少需要 sessionid。',
				'account.cookiePlaceholder': 'sessionid=...; passport_csrf_token=...',
				'account.cookie': 'Cookie',
				'account.save': '保存',
				'account.accounts': '已登录账号',
				'account.active': '当前使用',
				'account.select': '切换',
				'account.remove': '移除',
				'account.rename': '重命名',
				'account.recheck': '清除冷却并重试',
				'account.cooldown': '冷却中',
				'account.pool': '账号池',
				'account.poolOn': '开启账号池自动换号',
				'account.poolHint': '开启后，勾选的账号轮流服务；某个账号登录失效、被要求验证或被限流时，本次请求自动换下一个账号。',
				'account.poolMembers': '参与账号池的账号',
				'account.empty': '还没有登录任何豆包账号。',
				'account.refreshed': '已从本机读取登录态',
				'account.added': '新增',
				'account.updated': '更新',
				'account.skippedCount': '跳过',
				'account.sourceDesktop': '本机客户端',
				'account.sourceCdp': '调试端口',
				'account.sourceCookie': 'Cookie',
				'account.importCdp': '调试端口导入',
				'account.cdpHint': '客户端要以调试端口启动才能这样读：--remote-debugging-address=127.0.0.1 --remote-debugging-port=19226。只连本机回环地址。',
				'models.refreshedCount': '已刷新 {n} 个模型',
				'account.skipped': '跳过的配置',
				'account.confirmRemove': '移除后这个账号的登录态会从插件里删掉，粘贴来的 Cookie 账号只能重新登录。确定移除？',
				'account.deviceNote': '如果读不到，请在插件配置里把 userDataDir 指向豆包客户端的 User Data 目录。',
				'models.intro': '目录来自上游，倍率由上游给出，插件不写死也不猜。',
				'models.snapshotWarning': '当前显示的是内置快照，倍率要刷新后才有。',
				'models.refresh': '刷新模型目录',
				'models.refreshing': '正在刷新…',
				'models.source': '目录来源',
				'models.sourceOfficial': '上游目录',
				'models.sourceBuiltin': '内置快照',
				'models.updatedAt': '上次刷新',
				'models.rate': '积分倍率',
				'models.rateUnknown': '上游未给出',
				'models.contextWindow': '声明的是上游真实窗口。豆包服务端保存对话历史，插件每轮只上传新内容；只有在回退成整段重发时，才会按 256 KiB 请求体上限裁掉最早的部分。',
				'models.free': '免费',
				'models.context': '上下文',
				'models.levels': '推理档位',
				'models.enabled': '显示',
				'models.image': '图片输入',
				'models.imageHint': '默认开启，模型即可接收图片。若某个模型不吃图片，在这里单独关掉。',
				'models.needUpgrade': '需订阅',
				'models.noModels': '目录还没有刷新成功，先点一次刷新。',
				'cfg.intro': '这里改的是插件自身的运行参数：保存后立即生效，不需要重启；「恢复默认」会回到配置文件里的值。',
				'cfg.estimateUsage': '按文本估算用量',
				'cfg.estimateUsageHint': '上游不返回 token 用量时，按文本长度估算一个标记过的用量，仅供显示和上下文压力参考，不是计费依据。',
				'cfg.estimateOn': '当前生效：开启，用量按文本估算显示。',
				'cfg.estimateOff': '当前生效：关闭，上游不报用量时保持空白。',
				'cfg.maxConcurrent': '单账号并发',
				'cfg.maxConcurrentHint': '同一账号同时进行的回复条数上限（1–8）。调高会让多个回复在服务端交错，属于有意的取舍。',
				'cfg.busyWaitMs': '排队等待（毫秒）',
				'cfg.busyWaitMsHint': '并发占满时，新的一轮最多排队这么久（0–120000 毫秒）；超时会直接以「豆包正忙」拒绝，而不是悄悄延后开始。',
				'cfg.requestTimeoutSeconds': '请求超时（秒）',
				'cfg.requestTimeoutSecondsHint': '单次上游请求的超时时间（30–1800 秒）；超时按可重试错误返回。',
				'cfg.autoRefreshMinutes': '自动刷新间隔（分钟）',
				'cfg.autoRefreshMinutesHint': '后台自动刷新模型目录和积分的间隔（0–1440 分钟）；0 表示关闭自动刷新。',
				'cfg.defaultValue': '默认 {value}',
				'cfg.save': '保存',
				'cfg.reset': '恢复默认',
				'cfg.saved': '设置已保存',
				'cfg.resetDone': '已恢复默认设置',
				'cfg.invalid': '请输入范围内的有效数字。',
				'cfg.pathsTitle': '只读路径',
				'cfg.pathsHint': '这两项来自插件配置文件，在这里只读；要改请编辑插件配置。',
				'cfg.userDataDir': '客户端数据目录',
				'cfg.workspace': '工作目录',
				'cfg.notSet': '未设置',
				'credits.title': '积分',
				'credits.remaining': '剩余',
				'credits.quotaWindow': '订阅额度',
				'credits.checkin': '每日签到',
				'credits.checkedIn': '今日已签',
				'credits.notCheckedIn': '今日未签',
				'credits.continuous': '连续',
				'credits.checkinReadOnly': '签到只能在豆包客户端里完成，插件只读，不会代签。',
				'credits.refresh': '刷新积分',
				'credits.refreshing': '正在刷新…',
				'credits.noData': '还没有积分读数，点一次刷新。',
				'credits.needsAccount': '先在账号页导入一个账号，才有积分可读。',
				'credits.updatedAt': '更新于',
				'credits.points': '点数',
				'credits.used': '已用',
				'credits.total': '总量',
				'credits.expireAt': '到期',
				'credits.pointsMore': '还有 {n} 条未显示',
				'credits.pointsRemaining': '点数余额',
				'credits.noPoints': '该账号暂无点数活动',
				'credits.pointsReadOnly': '点数由豆包工作发放，插件只读显示，不会消耗。',
				'credits.checkinNone': '该账号暂无签到活动',
				'composer.remaining': '积分',
				'composer.remainingOne': '积分',
				'composer.checkedIn': '已签到',
				'composer.notCheckedIn': '未签到',
				'composer.open': '查看积分详情',
				'composer.account': '账号',
				'composer.pool': '账号池',
				'composer.accounts': '个账号',
				'composer.accountOne': '个账号',
				'composer.openSettings': '设置',
				'composer.openSettingsHint': '打开本插件的设置页（账号、模型、各项开关）',
				'composer.openSettingsFailed': '这台宿主没有通往插件设置页的入口',
				'common.loading': '正在读取…',
				'common.failed': '操作失败',
				'common.loadFailed': '加载失败',
				'common.refreshFailed': '刷新失败',
				'common.saving': '已保存',
				'common.retry': '重试',
				'common.timeout': '请求超时，请稍后再试。',
				'common.nonJson': '服务返回了非 JSON 内容：',
				'common.httpFailure': '请求失败（HTTP {code}）',
				'common.unknownReason': '未知原因',
				'common.listSeparator': '，',
				'common.titleSeparator': '：',
			},
			en: {
				'title': '豆包工作',
				'tab.account': 'Accounts',
				'tab.models': 'Models',
				'tab.config': 'Config',
				'account.intro': 'Read the sign-in from the local Doubao client, or paste a Cookie once. The plugin is read-only and never modifies the client.',
				'account.importDesktop': 'Read from local Doubao',
				'account.importCookie': 'Sign in with a cookie',
				'account.cookieHint': 'Copy the Cookie request header from a signed-in www.doubao.com tab. sessionid is required.',
				'account.cookiePlaceholder': 'sessionid=...; passport_csrf_token=...',
				'account.cookie': 'Cookie',
				'account.save': 'Save',
				'account.accounts': 'Signed-in accounts',
				'account.active': 'In use',
				'account.select': 'Switch',
				'account.remove': 'Remove',
				'account.rename': 'Rename',
				'account.recheck': 'Clear cooldowns and retry',
				'account.cooldown': 'Cooling down',
				'account.pool': 'Account pool',
				'account.poolOn': 'Automatic failover across the pool',
				'account.poolHint': 'When on, the checked accounts serve in turn; if one has an expired session, is asked to verify, or is rate limited, the request moves to the next account.',
				'account.poolMembers': 'Accounts in the pool',
				'account.empty': 'No Doubao account is signed in yet.',
				'account.refreshed': 'Read the sign-in from this machine',
				'account.added': 'added',
				'account.updated': 'updated',
				'account.skippedCount': 'skipped',
				'account.sourceDesktop': 'Local client',
				'account.sourceCdp': 'Debug port',
				'account.sourceCookie': 'Cookie',
				'account.importCdp': 'Import via debug port',
				'account.cdpHint': 'The client must be started with --remote-debugging-address=127.0.0.1 --remote-debugging-port=19226. Only loopback addresses are accepted.',
				'models.refreshedCount': 'Refreshed {n} models',
				'account.skipped': 'Skipped profiles',
				'account.confirmRemove': 'Removing this account deletes its sign-in from the plugin. An account added by pasting a cookie can only come back by signing in again. Remove it?',
				'account.deviceNote': 'If nothing is found, point the plugin config at the Doubao client\'s User Data directory (userDataDir).',
				'models.intro': 'The catalog comes from upstream, and so does every multiplier. The plugin neither hardcodes nor guesses them.',
				'models.snapshotWarning': 'Showing the built-in snapshot; multipliers appear after a refresh.',
				'models.refresh': 'Refresh catalog',
				'models.refreshing': 'Refreshing…',
				'models.source': 'Catalog source',
				'models.sourceOfficial': 'Upstream catalog',
				'models.sourceBuiltin': 'Built-in snapshot',
				'models.updatedAt': 'Last refresh',
				'models.rate': 'Credit multiplier',
				'models.rateUnknown': 'Not reported upstream',
				'models.contextWindow': 'The real upstream window. Doubao keeps the conversation server-side and the plugin uploads only new material per turn; only a full re-send is trimmed to stay under the 256 KiB request-body cap.',
				'models.free': 'Free',
				'models.context': 'Context',
				'models.levels': 'Reasoning efforts',
				'models.enabled': 'Show',
				'models.image': 'Image input',
				'models.imageHint': 'On by default so the model accepts images. Turn a model off here if it cannot take them.',
				'models.needUpgrade': 'Subscription',
				'models.noModels': 'The catalog has not loaded yet. Refresh it.',
				'cfg.intro': 'These are the plugin’s own runtime parameters: saving applies immediately without a restart, and “Reset to defaults” falls back to the config file.',
				'cfg.estimateUsage': 'Estimate usage from text',
				'cfg.estimateUsageHint': 'When upstream reports no token usage, publish a labelled estimate from text length. It is for display and context pressure only, never a billing figure.',
				'cfg.estimateOn': 'Currently on: usage is shown as a text estimate.',
				'cfg.estimateOff': 'Currently off: the meter stays blank when upstream reports no usage.',
				'cfg.maxConcurrent': 'Concurrent streams per account',
				'cfg.maxConcurrentHint': 'How many replies may run at once on one account (1–8). Raising it interleaves streams server-side; that is a deliberate trade.',
				'cfg.busyWaitMs': 'Queue wait (ms)',
				'cfg.busyWaitMsHint': 'How long a turn may queue while the account is saturated (0–120000 ms). Past that it is refused with "Doubao is busy" instead of starting silently later.',
				'cfg.requestTimeoutSeconds': 'Request timeout (seconds)',
				'cfg.requestTimeoutSecondsHint': 'Timeout for one upstream request (30–1800 s); a timeout surfaces as a retryable error.',
				'cfg.autoRefreshMinutes': 'Auto-refresh interval (minutes)',
				'cfg.autoRefreshMinutesHint': 'How often the catalog and credits refresh in the background (0–1440 min); 0 turns auto-refresh off.',
				'cfg.defaultValue': 'Default {value}',
				'cfg.save': 'Save',
				'cfg.reset': 'Restore defaults',
				'cfg.saved': 'Settings saved',
				'cfg.resetDone': 'Defaults restored',
				'cfg.invalid': 'Enter a valid number within the allowed range.',
				'cfg.pathsTitle': 'Read-only paths',
				'cfg.pathsHint': 'These two come from the plugin config file and are read-only here; edit the config to change them.',
				'cfg.userDataDir': 'Client data directory',
				'cfg.workspace': 'Workspace',
				'cfg.notSet': 'Not set',
				'credits.title': 'Credits',
				'credits.remaining': 'Remaining',
				'credits.quotaWindow': 'Allowance',
				'credits.checkin': 'Daily check-in',
				'credits.checkedIn': 'Checked in',
				'credits.notCheckedIn': 'Not checked in',
				'credits.continuous': 'Streak',
				'credits.checkinReadOnly': 'Check-in is only possible in the Doubao client. The plugin is read-only and never claims it.',
				'credits.refresh': 'Refresh credits',
				'credits.refreshing': 'Refreshing…',
				'credits.noData': 'No credit reading yet. Refresh once.',
				'credits.needsAccount': 'Import an account on the Accounts tab first; there is no credit to read yet.',
				'credits.updatedAt': 'Updated',
				'credits.points': 'Points',
				'credits.used': 'Used',
				'credits.total': 'Total',
				'credits.expireAt': 'Expires',
				'credits.pointsMore': '{n} more not shown',
				'credits.pointsRemaining': 'Point balance',
				'credits.noPoints': 'This account has no points activity',
				'credits.pointsReadOnly': 'Points are issued by Doubao Work. The plugin only reads them and never spends them.',
				'credits.checkinNone': 'This account has no check-in activity',
				'composer.remaining': 'credits',
				'composer.remainingOne': 'credit',
				'composer.checkedIn': 'checked in',
				'composer.notCheckedIn': 'not checked in',
				'composer.open': 'Open credit details',
				'composer.account': 'Account',
				'composer.pool': 'Account pool',
				'composer.accounts': 'accounts',
				'composer.accountOne': 'account',
				'composer.openSettings': 'Settings',
				'composer.openSettingsHint': "Open this plugin's settings page (accounts, models, switches)",
				'composer.openSettingsFailed': 'This host offers no route to the plugin settings page',
				'common.loading': 'Loading…',
				'common.failed': 'Action failed',
				'common.loadFailed': 'Failed to load',
				'common.refreshFailed': 'Failed to refresh',
				'common.saving': 'Saved',
				'common.retry': 'Retry',
				'common.timeout': 'The request timed out. Please try again.',
				'common.nonJson': 'The service returned non-JSON content: ',
				'common.httpFailure': 'Request failed (HTTP {code})',
				'common.unknownReason': 'unknown reason',
				'common.listSeparator': ', ',
				'common.titleSeparator': ': ',
			},
		}

		/* ------------------------------------------------------------------ *
		 * Language
		 *
		 * The Host renders this page inside its own document, and it already
		 * knows the UI language: the locale service is what the Host UI itself
		 * uses, `<html lang>` is synced from it, and the browser is the last
		 * resort. Chinese is the default when none of them says otherwise — a
		 * page that silently falls back to English is worse than one that stays
		 * on the language its users actually read.
		 * ------------------------------------------------------------------ */

		const LANG_KEY = 'dsh-connect-dbwork.lang'
		/**
		 * Set once the user picks a language here. From then on the Host locale
		 * must not override the pick; the flag survives reloads.
		 */
		const LANG_EXPLICIT_KEY = 'dcbw:lang-explicit'

		function mapLang(raw) {
			const text = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
			if (!text) return ''
			// zh/zh-* is Chinese. Every other named locale is not translated by
			// this bundle, so it reads English — returning "no answer" here used
			// to fall through to Chinese, which turned a Japanese Host into a
			// Chinese settings page.
			return text.startsWith('zh') ? 'zh' : 'en'
		}

		function savedLang() {
			try {
				const value = globalThis.localStorage?.getItem(LANG_KEY)
				return value === 'zh' || value === 'en' ? value : ''
			} catch {
				return ''
			}
		}

		function langExplicit() {
			try {
				return globalThis.localStorage?.getItem(LANG_EXPLICIT_KEY) === '1'
			} catch {
				return false
			}
		}

		function hostLang(ctxObj) {
			try {
				const service = typeof ctxObj?.get === 'function' ? ctxObj.get('locale') : null
				const snapshot = typeof service?.getSnapshot === 'function'
					? service.getSnapshot()
					: (typeof service?.getLocale === 'function' ? service.getLocale() : null)
				const mapped = mapLang(snapshot?.active ?? snapshot?.locale ?? snapshot)
				if (mapped) return mapped
			} catch { /* locale service unavailable */ }
			try {
				const mapped = mapLang(globalThis.document?.documentElement?.lang)
				if (mapped) return mapped
			} catch { /* no DOM */ }
			try {
				const nav = globalThis.navigator
				const candidates = [nav?.language, ...(Array.isArray(nav?.languages) ? nav.languages : [])]
				for (const candidate of candidates) {
					const mapped = mapLang(candidate)
					if (mapped) return mapped
				}
			} catch { /* no navigator */ }
			return ''
		}

		function detectLang(ctxObj) {
			// An explicit pick outranks everything: the user already answered this
			// question, including across later Host locale changes.
			if (langExplicit()) return savedLang() || 'zh'
			// Otherwise the Host is the best authority (and follows its later
			// switches); a stale saved value is only the fallback.
			return hostLang(ctxObj) || savedLang() || 'zh'
		}

		function relayout() {
			for (const listener of [...langListeners]) {
				try { listener(LANG) } catch { /* a broken listener must not break the rest */ }
			}
		}

		let LANG = detectLang()
		const langListeners = new Set()

		function onLangChange(listener) {
			langListeners.add(listener)
			return () => { langListeners.delete(listener) }
		}

		function setLang(next) {
			const value = next === 'en' ? 'en' : 'zh'
			try { globalThis.localStorage?.setItem(LANG_KEY, value) } catch { /* private mode */ }
			try { globalThis.localStorage?.setItem(LANG_EXPLICIT_KEY, '1') } catch { /* private mode */ }
			LANG = value
			relayout()
		}

		const t = (key, vars) => {
			const template = STRINGS[LANG]?.[key] ?? STRINGS.zh[key] ?? key
			if (!vars) return template
			return String(template).replace(/\{(\w+)\}/g, (match, name) => (
				vars[name] === undefined ? match : String(vars[name])
			))
		}

		/* ------------------------------------------------------------------ *
		 * Host API
		 * ------------------------------------------------------------------ */

		/*
		 * The provider route the Host registered for this plugin. It must equal
		 * `PROVIDER` in `lib/catalog.mjs` (the route handed to
		 * `ctx.llm.registerAdapter`): the composer readout is gated on the model
		 * picker's live selection, and a stale id would hide it forever.
		 */
		const PROVIDER = 'doubaowork'

		const API = '/plugins/dsh-connect-dbwork'

		/**
		 * Popover geometry. The panel is position:fixed and portaled, so its
		 * own CSS width/height cannot constrain it against the window — the
		 * anchor math below has to know both numbers to clamp it.
		 */
		const POPOVER_WIDTH = 320
		const POPOVER_GAP = 8
		const POPOVER_HEIGHT = 220

		/** Resolve against the page base so a sub-path mount keeps its prefix. */
		function resolveUrl(logical) {
			const base = globalThis.document?.baseURI
			if (!base) return logical
			try {
				const url = new URL(logical, base)
				return url.pathname + url.search
			} catch {
				return logical
			}
		}

		/** How long a settings-page request may hang before it is given up. */
		const REQUEST_TIMEOUT_MS = 20000
		/**
		 * Long enough for the import path that may raise an OS permission prompt:
		 * the user, not the plugin, decides when that dialog closes.
		 */
		const IMPORT_TIMEOUT_MS = 120000

		async function request(path, init = {}) {
			/*
			 * A request that never settles used to leave the panel stuck in "busy"
			 * with no way out — the import path can block on a system dialog and the
			 * credit path on a hung socket. A timeout turns a hang into an ordinary,
			 * retryable error.
			 */
			const timeoutMs = Number.isFinite(init.timeoutMs) ? init.timeoutMs : REQUEST_TIMEOUT_MS
			const { timeoutMs: _ignored, ...rest } = init
			const controller = new AbortController()
			let timedOut = false
			const timer = globalThis.setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs)
			const external = rest.signal
			const forwardAbort = () => controller.abort()
			if (external) {
				if (external.aborted) controller.abort()
				else external.addEventListener('abort', forwardAbort, { once: true })
			}
			try {
				const response = await fetch(resolveUrl(API + path), {
					credentials: 'same-origin',
					...rest,
					signal: controller.signal,
				})
				const text = await response.text()
				let body
				try { body = text ? JSON.parse(text) : {} } catch {
					throw new Error(t('common.nonJson') + text.slice(0, 120))
				}
				if (!response.ok) {
					throw new Error(body?.error || t('common.httpFailure').replace('{code}', String(response.status)))
				}
				return body
			} catch (cause) {
				if (timedOut) throw new Error(t('common.timeout'))
				throw cause
			} finally {
				globalThis.clearTimeout(timer)
				/*
				 * The listener is bound to the CALLER's signal, which can outlive
				 * this request (a component-scoped controller across a long
				 * session). `{ once: true }` only removes it when the signal
				 * aborts, so a normal finish must detach it here or every request
				 * leaves one behind.
				 */
				if (external) external.removeEventListener?.('abort', forwardAbort)
			}
		}

		const getJson = (path) => request(path, { method: 'GET' })
		const postJson = (path, payload, timeoutMs) => request(path, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(payload ?? {}),
			...(Number.isFinite(timeoutMs) ? { timeoutMs } : {}),
		})

		/* ------------------------------------------------------------------ *
		 * Styles
		 *
		 * Rendered as a React element inside each registration so unmounting the
		 * plugin removes them with it.
		 * ------------------------------------------------------------------ */

		const CSS = `
.dcbw-root{display:flex;flex-direction:column;gap:14px;min-width:0;
  color:var(--dsw-alias-label-primary,#e8e9ed);font-size:13px;line-height:1.5}
.dcbw-tabs{display:flex;gap:2px;border-bottom:1px solid var(--dsw-alias-border-l1,#2a2c33)}
.dcbw-langbar{display:flex;align-items:center;justify-content:flex-end;gap:6px;margin:0 0 6px}
.dcbw-langbtn{appearance:none;cursor:pointer;font-size:11px;line-height:16px;padding:2px 9px;
  border-radius:999px;border:1px solid var(--dsw-alias-border-l2,#3a3d45);background:transparent;
  color:var(--dsw-alias-label-secondary,#a9adb8)}
.dcbw-langbtn:hover{background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.1))}
.dcbw-langbtn[data-on="true"]{color:var(--dsw-alias-label-primary,#e8e9ed);
  border-color:var(--dsw-alias-brand-primary,#5686fe);
  background:var(--dsw-alias-brand-primary-weak,rgba(86,134,254,.14))}
.dcbw-tab{appearance:none;border:0;background:transparent;cursor:pointer;
  padding:7px 12px;border-radius:7px 7px 0 0;font-size:13px;line-height:18px;
  color:var(--dsw-alias-label-secondary,#a9adb8)}
.dcbw-tab:hover{background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.1))}
.dcbw-tab[data-on="true"]{color:var(--dsw-alias-label-primary,#e8e9ed);
  box-shadow:inset 0 -2px 0 var(--dsw-alias-brand-primary,#5686fe)}
.dcbw-panel{display:flex;flex-direction:column;gap:12px;min-width:0}
.dcbw-card{border:1px solid var(--dsw-alias-border-l1,#2a2c33);
  border-radius:var(--dsw-radius-xl,10px);
  background:var(--dsw-alias-bg-layer-1,#1b1d23);padding:12px;display:flex;
  flex-direction:column;gap:10px;min-width:0}
.dcbw-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dcbw-title{font-weight:600;font-size:13px}
.dcbw-hint{color:var(--dsw-alias-label-tertiary,#8b8f9a);font-size:12px;line-height:1.5;
  overflow-wrap:anywhere}
.dcbw-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.dcbw-grow{flex:1 1 auto;min-width:120px}
.dcbw-btn{appearance:none;cursor:pointer;font-size:12px;line-height:18px;
  padding:5px 10px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2,#3a3d45);
  background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.1));
  color:var(--dsw-alias-label-primary,#e8e9ed);white-space:nowrap}
.dcbw-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.18))}
.dcbw-btn:disabled{opacity:.5;cursor:default}
.dcbw-btn[data-primary="true"]{background:var(--dsw-alias-brand-primary,#5686fe);
  border-color:transparent;color:#fff}
.dcbw-btn[data-danger="true"]{color:var(--dsw-alias-state-error-primary,#f1667a)}
.dcbw-input{flex:1 1 auto;min-width:0;font:inherit;font-size:12px;
  padding:6px 9px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2,#3a3d45);
  background:var(--dsw-alias-bg-base,#12141a);color:var(--dsw-alias-label-primary,#e8e9ed)}
.dcbw-input:focus{outline:2px solid var(--dsw-alias-brand-primary,#5686fe);outline-offset:1px}
.dcbw-ta{min-height:64px;resize:vertical;font-family:inherit;width:100%}
.dcbw-rate{display:inline-flex;align-items:center;padding:1px 6px;border-radius:999px;
  font-size:11px;line-height:16px;font-variant-numeric:tabular-nums;flex:0 0 auto;
  border:1px solid var(--dsw-alias-border-l2,#3a3d45);
  color:var(--dsw-alias-label-secondary,#a9adb8)}
.dcbw-rate[data-tone="success"]{color:var(--dsw-alias-state-success-primary,#3fb950);
  border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary,#3fb950) 45%,transparent)}
.dcbw-rate[data-tone="info"]{color:var(--dsw-alias-brand-primary,#5686fe);
  border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#5686fe) 45%,transparent)}
.dcbw-rate[data-tone="warning"]{color:var(--dsw-alias-state-warn-primary,#d29922);
  border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d29922) 45%,transparent)}
.dcbw-sw{appearance:none;cursor:pointer;width:32px;height:18px;border-radius:999px;
  border:0;position:relative;flex:0 0 auto;background:var(--dsw-alias-state-idle-primary,#4a4d55);
  transition:background .12s ease;padding:0}
/* The knob is control artwork, not a surface: it has to read against the brand
   track in BOTH themes, and no theme token is light-on-blue in both. Everything
   else in this stylesheet is a var(--dsw-*) reference; this one literal is
   deliberate and is the only one. */
.dcbw-sw::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;
  border-radius:999px;background:#fff;transition:transform .12s ease}
.dcbw-sw[data-on="true"]{background:var(--dsw-alias-brand-primary,#5686fe)}
.dcbw-sw[data-on="true"]::after{transform:translateX(14px)}
.dcbw-sw:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#5686fe);outline-offset:2px}
.dcbw-sw:disabled{opacity:.45;cursor:default}
.dcbw-models{display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l1,#2a2c33);
  border-radius:10px;overflow:hidden}
.dcbw-model{display:flex;align-items:center;gap:10px;padding:9px 12px;min-width:0;
  border-bottom:1px solid var(--dsw-alias-border-l1,#2a2c33);flex-wrap:wrap}
.dcbw-model:last-child{border-bottom:0}
.dcbw-model[data-off="true"]{opacity:.55}
.dcbw-model-name{font-size:12.5px;min-width:110px;flex:0 1 auto;overflow-wrap:anywhere}
.dcbw-model-meta{color:var(--dsw-alias-label-tertiary,#8b8f9a);font-size:11.5px;
  flex:1 1 auto;min-width:90px}
.dcbw-err{color:var(--dsw-alias-state-error-primary,#f1667a);font-size:12px;overflow-wrap:anywhere}
.dcbw-ok{color:var(--dsw-alias-state-success-primary,#3fb950);font-size:12px}
.dcbw-list{display:flex;flex-direction:column;gap:8px;min-width:0}
.dcbw-acct{display:flex;align-items:center;gap:8px;flex-wrap:wrap;
  padding:9px 12px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1,#2a2c33)}
.dcbw-acct[data-active="true"]{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#5686fe) 55%,transparent)}
.dcbw-tag{font-size:11px;line-height:16px;padding:0 6px;border-radius:999px;
  background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.14));
  color:var(--dsw-alias-label-secondary,#a9adb8);flex:0 0 auto}
.dcbw-kv{display:flex;gap:18px;flex-wrap:wrap}
.dcbw-kv>div{display:flex;flex-direction:column;gap:2px;min-width:60px}
.dcbw-kv dt{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8f9a);margin:0}
.dcbw-kv dd{margin:0;font-size:15px;font-variant-numeric:tabular-nums}
.dcbw-pill{display:inline-flex;align-items:center;min-width:0}
.dcbw-pill-btn{appearance:none;display:inline-flex;align-items:center;align-self:stretch;
  padding:2px 6px;border:0;border-radius:6px;background:transparent;
  font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,#8b8f9a);
  white-space:nowrap;cursor:pointer;font-variant-numeric:tabular-nums}
.dcbw-pill-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14))}
.dcbw-pill-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#5686fe);outline-offset:1px}
.dcbw-pop{position:fixed;z-index:60;box-sizing:border-box;width:320px;max-width:calc(100vw - 16px);padding:10px 12px;
  border-radius:var(--dsw-radius-xl,10px);border:1px solid var(--dsw-alias-border-l1,#2a2c33);
  background:var(--dsw-alias-bg-overlay,#22242b);
  /* Popover elevation: the overlay surface already carries a border, so the
     shadow only has to separate it from the page, not define it. */
  box-shadow:0 12px 32px color-mix(in srgb,var(--dsw-alias-bg-base,#000) 70%,transparent);
  font-size:12px;line-height:1.55;
  color:var(--dsw-alias-label-primary,#e8e9ed);display:flex;flex-direction:column;gap:6px}
.dcbw-pop-row{display:flex;justify-content:space-between;gap:12px}
.dcbw-pop-row>span:first-child{color:var(--dsw-alias-label-tertiary,#8b8f9a)}
.dcbw-pop-foot{display:flex;justify-content:flex-end;gap:6px;margin-top:2px;
  padding-top:8px;border-top:1px solid var(--dsw-alias-border-l1,#2a2c33)}
/* The settings affordance is a PILL, not a grey chip. A bordered neutral button
   at this size reads as a fourth read-only row (the popover above it is a list
   of label/value rows); the brand tint plus the gear is what makes it read as
   "this one does something". */
.dcbw-pop-settings{appearance:none;flex:none;display:inline-flex;align-items:center;gap:4px;
  padding:3px 8px 3px 6px;border:1px solid transparent;border-radius:999px;
  background:rgba(86,134,254,.10);color:var(--dsw-alias-brand-primary,#5686fe);
  font:inherit;font-size:11px;line-height:16px;font-weight:500;cursor:pointer;
  transition:background-color .12s ease,border-color .12s ease}
.dcbw-pop-settings:hover{background:rgba(86,134,254,.18);border-color:rgba(86,134,254,.34);
  color:var(--dsw-alias-brand-primary,#5686fe)}
.dcbw-pop-settings:active{background:rgba(86,134,254,.26)}
.dcbw-pop-settings:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#5686fe);outline-offset:1px}
/* The gear must not shrink when the label is a longer word ("Settings" vs
   "设置"); a flex item defaults to shrinking and would squash it into an oval. */
.dcbw-pop-settings-icon{flex:none;display:block}
.dcbw-pop-settings-label{flex:none;white-space:nowrap}
.dcbw-pop-settings[disabled]{opacity:.55;cursor:progress}
@media (prefers-reduced-motion:reduce){.dcbw-pop-settings{transition:none}}
.dcbw-pop-error{margin:0;display:flex;align-items:center;gap:6px;color:var(--dsw-alias-label-warning,#e0a33a);
  font-size:11px;line-height:1.5}
.dcbw-pop-error-text{flex:1 1 auto;min-width:0}
.dcbw-pop-retry{appearance:none;flex:none;padding:2px 7px;border:1px solid rgba(224,163,58,.38);
  border-radius:999px;background:rgba(224,163,58,.12);color:var(--dsw-alias-label-warning,#e0a33a);
  font:inherit;font-size:11px;line-height:16px;cursor:pointer}
.dcbw-pop-retry:hover{background:rgba(224,163,58,.2)}
.dcbw-pop-retry:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#5686fe);outline-offset:1px}
/* Config tab. A numeric field stacks label → control → hint → error, so a
   range complaint sits under the input that caused it without moving the
   surrounding rows. */
.dcbw-cfg-field{display:flex;flex-direction:column;gap:5px;min-width:0}
.dcbw-cfg-label{font-size:12.5px;color:var(--dsw-alias-label-primary,#e8e9ed)}
.dcbw-cfg-num{flex:0 0 auto;width:170px;font-variant-numeric:tabular-nums}
.dcbw-cfg-toggle{display:inline-flex;align-items:center;gap:8px;cursor:pointer;
  font-size:12.5px;color:var(--dsw-alias-label-primary,#e8e9ed)}
.dcbw-cfg-check{appearance:auto;width:16px;height:16px;margin:0;flex:0 0 auto;
  cursor:pointer;accent-color:var(--dsw-alias-brand-primary,#5686fe)}
.dcbw-cfg-check:disabled{cursor:default;opacity:.5}
.dcbw-cfg-check:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#5686fe);outline-offset:2px}
.dcbw-cfg-path{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;
  overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary,#a9adb8)}
`

		function PluginStyle() {
			return h('style', { 'data-plugin': 'dsh-connect-dbwork' }, CSS)
		}

		/* ------------------------------------------------------------------ *
		 * Primitives
		 * ------------------------------------------------------------------ */

		function Switch(props) {
			return h('button', {
				type: 'button',
				className: 'dcbw-sw',
				role: 'switch',
				'aria-checked': props.on ? 'true' : 'false',
				'aria-label': props.label,
				'data-on': props.on ? 'true' : 'false',
				disabled: props.disabled ? true : undefined,
				onClick: () => { if (!props.disabled) props.onChange(!props.on) },
			})
		}

		function formatNumber(value) {
			if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
			return value.toLocaleString()
		}

		/** "5 天" / "5 days": English spells the singular out, Chinese does not inflect. */
		function formatDays(count) {
			if (LANG === 'zh') return `${count} 天`
			return count === 1 ? '1 day' : `${count} days`
		}

		function formatTime(ms) {
			if (!ms) return '—'
			try { return new Date(ms).toLocaleString() } catch { return '—' }
		}

		function rateTone(model) {
			if (model.free) return 'success'
			if (typeof model.rate !== 'number') return 'neutral'
			if (model.rate <= 0.1) return 'success'
			if (model.rate <= 0.6) return 'info'
			if (model.rate <= 1) return 'neutral'
			return 'warning'
		}

		/* ------------------------------------------------------------------ *
		 * Accounts tab
		 * ------------------------------------------------------------------ */

		function AccountsTab(props) {
			/*
			 * The cookie box, rename drafts and the skipped-profile list are
			 * owned by SettingsSection: this panel unmounts on every tab switch,
			 * and local state here would silently discard a half-typed cookie or
			 * a rename draft. The setters are the same useState setters, just
			 * destructured from props.
			 */
			const {
				data, busy, run,
				cookie, setCookie,
				drafts, setDrafts,
				skipped, setSkipped,
			} = props
			const [showCookie, setShowCookie] = React.useState(false)

			const accounts = data?.accounts ?? []
			const pool = data?.pool ?? { enabled: false, members: [] }

			/**
			 * Import from one source. `auto` is the button: the disk first, the
			 * debug port when the disk cannot be read, so a single click covers
			 * both the everyday case and the client this plugin cannot decrypt.
			 */
			const importFrom = (source) => run(async () => {
				const result = await postJson('/import', { source }, IMPORT_TIMEOUT_MS)
				const reasons = Array.isArray(result.skipped) ? result.skipped : []
				setSkipped(reasons)
				const parts = []
				// `added` is a count now; older replies carried an id array.
				const added = Array.isArray(result.added) ? result.added.length : Number(result.added) || 0
				if (added) parts.push(`${t('account.added')} ${added}`)
				if (result.updated) parts.push(`${t('account.updated')} ${result.updated}`)
				if (reasons.length) parts.push(`${t('account.skippedCount')} ${reasons.length}`)
				return parts.length
					? `${t('account.refreshed')}${t('common.titleSeparator')}${parts.join(t('common.listSeparator'))}`
					: t('account.refreshed')
			})

			const importCookie = () => run(async () => {
				await postJson('/import', { source: 'cookie', cookie }, IMPORT_TIMEOUT_MS)
				setCookie('')
				setShowCookie(false)
				setSkipped([])
				return t('common.saving')
			})

			const select = (id) => run(() => postJson('/accounts', { action: 'select', id }))
			const remove = (id) => {
				if (!globalThis.confirm?.(t('account.confirmRemove'))) return undefined
				setSkipped([])
				return run(() => postJson('/accounts', { action: 'remove', id }))
			}
			// Rechecking may touch the client's database and the upstream, so it gets the
			// long budget like an import.
			const recheck = () => run(() => postJson('/accounts', { action: 'recheck' }, IMPORT_TIMEOUT_MS))
			const saveLabel = (id) => run(async () => {
				if (typeof drafts[id] !== 'string') return undefined
				await postJson('/accounts', { action: 'label', id, label: drafts[id] })
				setDrafts({ ...drafts, [id]: undefined })
				return t('common.saving')
			})

			const togglePool = (enabled) => run(() => postJson('/pool', { enabled }))
			const toggleMember = (id, on) => {
				const members = new Set(pool.members)
				if (on) members.add(id)
				else members.delete(id)
				return run(() => postJson('/pool', { members: [...members] }))
			}

			return h('div', { className: 'dcbw-panel' }, [
				h('div', { className: 'dcbw-hint', key: 'intro' }, t('account.intro')),
				h('div', { className: 'dcbw-row', key: 'actions' }, [
					h('button', {
						key: 'desktop',
						type: 'button',
						className: 'dcbw-btn',
						'data-primary': 'true',
						disabled: busy,
						onClick: () => importFrom('auto'),
					}, t('account.importDesktop')),
					h('button', {
						key: 'cdp',
						type: 'button',
						className: 'dcbw-btn',
						title: t('account.cdpHint'),
						disabled: busy,
						onClick: () => importFrom('cdp'),
					}, t('account.importCdp')),
					h('button', {
						key: 'cookie',
						type: 'button',
						className: 'dcbw-btn',
						disabled: busy,
						onClick: () => setShowCookie(!showCookie),
					}, t('account.importCookie')),
					accounts.length
						? h('button', {
							key: 'recheck',
							type: 'button',
							className: 'dcbw-btn',
							disabled: busy,
							onClick: recheck,
						}, t('account.recheck'))
						: null,
				]),
				showCookie
					? h('div', { className: 'dcbw-card', key: 'cookie' }, [
						h('div', { className: 'dcbw-hint', key: 'hint' }, t('account.cookieHint')),
						h('textarea', {
							key: 'input',
							className: 'dcbw-input dcbw-ta',
							'aria-label': t('account.cookie'),
							placeholder: t('account.cookiePlaceholder'),
							value: cookie,
							onChange: (event) => setCookie(event.target.value),
						}),
						h('div', { className: 'dcbw-row', key: 'go' }, [
							h('button', {
								key: 'save',
								type: 'button',
								className: 'dcbw-btn',
								'data-primary': 'true',
								disabled: busy || !cookie.trim(),
								onClick: importCookie,
							}, t('account.save')),
						]),
					])
					: null,
				// A skipped profile explains itself here: "跳过 2" with an empty list
				// gives the user nothing to act on, and the common cause (app-bound
				// cookies, a locked database) has a known remedy.
				skipped.length
					? h('div', { className: 'dcbw-card', key: 'skipped' }, [
						h('div', { className: 'dcbw-head', key: 'head' }, [
							h('span', { className: 'dcbw-title', key: 't' }, t('account.skipped')),
							h('span', { className: 'dcbw-tag', key: 'c' }, String(skipped.length)),
						]),
						...skipped.slice(0, 5).map((row, index) => h('div', {
							key: `s${index}`,
							className: 'dcbw-hint',
						}, `${row.profile || '—'}${t('common.titleSeparator')}${row.reason || t('common.unknownReason')}`)),
						h('div', { className: 'dcbw-hint', key: 'note' }, t('account.deviceNote')),
					])
					: null,
				h('div', { className: 'dcbw-card', key: 'list' }, [
					h('div', { className: 'dcbw-head', key: 'head' }, [
						h('span', { className: 'dcbw-title', key: 'title' }, t('account.accounts')),
						h('span', { className: 'dcbw-tag', key: 'count' }, String(accounts.length)),
					]),
					accounts.length
						? h('div', { className: 'dcbw-list', key: 'rows' }, accounts.map((account) => h('div', {
							key: account.id,
							className: 'dcbw-acct',
							'data-active': account.isActive ? 'true' : 'false',
						}, [
							h('div', { className: 'dcbw-grow', key: 'name' }, [
								h('div', { key: 'l', style: { fontSize: '12.5px' } },
									account.label || account.id.slice(0, 8)),
								h('div', { className: 'dcbw-hint', key: 'm' }, [
									account.source === 'desktop'
										? t('account.sourceDesktop')
										: account.source === 'cdp'
											? t('account.sourceCdp')
											: t('account.sourceCookie'),
									account.profile ? ` · ${account.profile}` : '',
									account.cooldown
										? ` · ${t('account.cooldown')}${t('common.titleSeparator')}${account.cooldown.reason}`
										: '',
								].join('')),
							]),
							account.isActive
								? h('span', { className: 'dcbw-tag', key: 'a' }, t('account.active'))
								: null,
							h('input', {
								key: 'rename',
								className: 'dcbw-input',
								style: { flex: '0 1 110px', minWidth: '72px' },
								'aria-label': t('account.rename'),
								placeholder: t('account.rename'),
								value: drafts[account.id] ?? '',
								onChange: (event) => setDrafts({ ...drafts, [account.id]: event.target.value }),
								onKeyDown: (event) => {
									/*
									 * Enter while a Chinese IME is composing belongs to
									 * the IME (it confirms the candidate), not to this
									 * field — saving there renames the account with the
									 * pre-conversion text. `isComposing` covers current
									 * engines and keyCode 229 covers older Safari.
									 */
									const native = event.nativeEvent
									if (native && native.isComposing) return
									if (event.keyCode === 229) return
									if (event.key === 'Enter') saveLabel(account.id)
								},
							}),
							h('button', {
								key: 'save',
								type: 'button',
								className: 'dcbw-btn',
								disabled: busy,
								onClick: () => saveLabel(account.id),
							}, t('account.save')),
							account.isActive
								? null
								: h('button', {
									key: 'sel',
									type: 'button',
									className: 'dcbw-btn',
									disabled: busy,
									onClick: () => select(account.id),
								}, t('account.select')),
							h('button', {
								key: 'rm',
								type: 'button',
								className: 'dcbw-btn',
								'data-danger': 'true',
								disabled: busy,
								onClick: () => remove(account.id),
							}, t('account.remove')),
						])))
						: h('div', { className: 'dcbw-hint', key: 'empty' }, t('account.empty')),
				]),
				h('div', { className: 'dcbw-card', key: 'pool' }, [
					h('div', { className: 'dcbw-head', key: 'head' }, [
						h('span', { className: 'dcbw-title', key: 't' }, t('account.pool')),
						h('span', { className: 'dcbw-grow', key: 'sp' }),
						h(Switch, {
							key: 'sw',
							on: pool.enabled,
							label: t('account.poolOn'),
							disabled: busy || !accounts.length,
							onChange: togglePool,
						}),
					]),
					h('div', { className: 'dcbw-hint', key: 'hint' }, t('account.poolHint')),
					accounts.length
						? h('div', { className: 'dcbw-list', key: 'members' }, [
							h('div', { className: 'dcbw-hint', key: 'label' }, t('account.poolMembers')),
							...accounts.map((account) => h('div', {
								key: account.id,
								className: 'dcbw-row',
							}, [
								h(Switch, {
									key: 'sw',
									on: pool.members.includes(account.id),
									label: account.label || account.id.slice(0, 8),
									disabled: busy,
									onChange: (on) => toggleMember(account.id, on),
								}),
								h('span', { key: 'n', style: { fontSize: '12.5px' } },
									account.label || account.id.slice(0, 8)),
							])),
						])
						: null,
				]),
				h(CreditsCard, { key: 'credits', data, busy, run }),
			])
		}

		/** Rows past this would push the check-in line off a short panel. */
		const POINT_ROWS_MAX = 6

		function CreditsCard(props) {
			const { data, busy, run } = props
			const credits = data?.credits ?? {}
			const quota = credits.quota
			const checkin = credits.checkin
			const points = credits.points
			const windows = Array.isArray(quota?.windows) ? quota.windows : []
			const hasAccount = (data?.accounts ?? []).length > 0

			/**
			 * Refresh through the /credits response, not through a reload.
			 *
			 * The host answers a failed read with `quotaError`/`checkinError`
			 * beside the cached reading. Reloading the snapshot would show the old
			 * numbers and look like a refresh that simply changed nothing.
			 */
			const refresh = () => run(async () => {
				const result = await postJson('/credits', { force: true }, IMPORT_TIMEOUT_MS)
				const failures = [result?.credits?.quotaError, result?.credits?.checkinError, result?.credits?.pointsError].filter(Boolean)
				if (failures.length) throw new Error(failures.join(t('common.listSeparator')))
				return t('common.saving')
			})

			const windowViews = windows
				.filter((row) => row.total !== null && row.total !== undefined)
				.slice(0, 4)

			/*
			 * One line per grant. `points[]` is the office-skill allowance
			 * itself and `connectors[]` the issuers, but both arrive in the same
			 * row shape, so they share one list instead of two near-identical
			 * blocks.
			 */
			const pointRows = points && points.available !== false
				? [...(points.points ?? []), ...(points.connectors ?? [])].filter(Boolean)
				: []

			// "used / total" only when upstream reported both; a lone number
			// stands on its own rather than being padded with a dash.
			const pointDetail = (row) => {
				if (typeof row.used === 'number' && typeof row.total === 'number') {
					return `${t('credits.used')} ${formatNumber(row.used)} / ${formatNumber(row.total)}`
				}
				if (typeof row.total === 'number') {
					return `${t('credits.total')} ${formatNumber(row.total)}`
				}
				if (typeof row.remaining === 'number') {
					return `${t('credits.pointsRemaining')} ${formatNumber(row.remaining)}`
				}
				return '—'
			}

			// A null remainder means upstream did not report it, which is not the
			// same as zero: showing "0 / total" would claim the user is out.
			const amountText = (remaining, total) => {
				const left = typeof remaining === 'number' ? formatNumber(remaining) : '—'
				const whole = typeof total === 'number' ? formatNumber(total) : '—'
				return `${left} / ${whole}`
			}

			return h('div', { className: 'dcbw-card' }, [
				h('div', { className: 'dcbw-head', key: 'head' }, [
					h('span', { className: 'dcbw-title', key: 't' }, t('credits.title')),
					h('span', { className: 'dcbw-grow', key: 'sp' }),
					h('button', {
						key: 'r',
						type: 'button',
						className: 'dcbw-btn',
						disabled: busy || !hasAccount,
						title: hasAccount ? undefined : t('credits.needsAccount'),
						onClick: refresh,
					}, busy ? t('credits.refreshing') : t('credits.refresh')),
				]),
				!hasAccount
					? h('div', { className: 'dcbw-hint', key: 'needs' }, t('credits.needsAccount'))
					: quota
						? h('dl', { className: 'dcbw-kv', key: 'kv' }, [
						typeof quota.remaining === 'number'
							? h('div', { key: 'rem' }, [
								h('dt', { key: 'k' }, t('credits.remaining')),
								h('dd', { key: 'v' }, formatNumber(quota.remaining)),
							])
							: null,
						...windowViews.map((row, index) => h('div', { key: `w${index}` }, [
							h('dt', { key: 'k' }, row.name || t('credits.quotaWindow')),
							h('dd', { key: 'v' }, amountText(row.remaining, row.total)),
						])),
					])
					: h('div', { className: 'dcbw-hint', key: 'nodata' }, t('credits.noData')),
				quota?.updatedAt
					? h('div', { className: 'dcbw-hint', key: 'up' },
						`${t('credits.updatedAt')} ${formatTime(quota.updatedAt)}`)
					: null,
				/*
				 * Points ("点数") is the office-skill allowance. An account with
				 * no activity answers with empty arrays, so `available` being
				 * true with zero rows is "nothing to spend", not "read failed".
				 * Zero rows therefore says so instead of drawing a 0 balance:
				 * "no program" and "spent to nothing" are different facts. A
				 * missing reading (no refresh yet) stays "—" rather than
				 * claiming the account has no program.
				 */
				h('div', { className: 'dcbw-row', key: 'points' }, [
					h('span', { className: 'dcbw-title', key: 'k', style: { fontSize: '12.5px' } },
						t('credits.points')),
					!points
						? h('span', { className: 'dcbw-hint', key: 'v' }, '—')
						: pointRows.length > 0
							? h('span', { key: 'v', className: 'dcbw-ok' }, [
								t('credits.pointsRemaining'),
								' ',
								formatNumber(typeof points.remaining === 'number' ? points.remaining : 0),
							].join(''))
							: h('span', { className: 'dcbw-hint', key: 'v' }, t('credits.noPoints')),
				]),
				/*
				 * The upstream returns one row per grant, each with its own used
				 * and total. Collapsing them into a single sum would hide which
				 * skill the points belong to, so each row keeps its own line.
				 */
				pointRows.length > 0
					? h('div', { className: 'dcbw-list', key: 'plist' }, [
						...pointRows.slice(0, POINT_ROWS_MAX).map((row, index) => h('div', {
							className: 'dcbw-row',
							key: `p${index}`,
						}, [
							h('span', { className: 'dcbw-model-name', key: 'n' },
								row.title || row.key || t('credits.points')),
							h('span', { className: 'dcbw-hint', key: 'm' },
								pointDetail(row)),
							row.expireTime
								? h('span', { className: 'dcbw-hint', key: 'e' },
									`${t('credits.expireAt')} ${formatTime(row.expireTime)}`)
								: null,
						])),
						// Truncation has to say so: a list that silently stops at
						// six rows reads as "that is all the points there are".
						pointRows.length > POINT_ROWS_MAX
							? h('div', { className: 'dcbw-hint', key: 'more' },
								t('credits.pointsMore', { n: pointRows.length - POINT_ROWS_MAX }))
							: null,
					])
					: null,
				h('div', { className: 'dcbw-row', key: 'checkin' }, [
					h('span', { className: 'dcbw-title', key: 'k', style: { fontSize: '12.5px' } },
						t('credits.checkin')),
					checkin && checkin.available === false
						? h('span', { className: 'dcbw-hint', key: 'v' }, t('credits.checkinNone'))
						: checkin
							? h('span', {
								key: 'v',
								className: checkin.checkedInToday ? 'dcbw-ok' : 'dcbw-hint',
							}, [
								checkin.checkedInToday ? t('credits.checkedIn') : t('credits.notCheckedIn'),
								typeof checkin.continuousDays === 'number'
									? ` · ${t('credits.continuous')} ${formatDays(checkin.continuousDays)}`
									: '',
							].join(''))
							: h('span', { className: 'dcbw-hint', key: 'v' }, '—'),
				]),
				h('div', { className: 'dcbw-hint', key: 'ro' }, t('credits.checkinReadOnly')),
				points && points.available !== false
					&& (points.points?.length ?? 0) + (points.connectors?.length ?? 0) > 0
					? h('div', { className: 'dcbw-hint', key: 'pro' }, t('credits.pointsReadOnly'))
					: null,
			])
		}

		/* ------------------------------------------------------------------ *
		 * Models tab
		 * ------------------------------------------------------------------ */

		function ModelsTab(props) {
			const { data, busy, run } = props
			const models = data?.models ?? []
			const catalog = data?.catalog ?? {}

			const refresh = () => run(async () => {
				const result = await postJson('/models', { action: 'refresh' }, IMPORT_TIMEOUT_MS)
				if (result?.refresh && result.refresh.ok === false) {
					throw new Error(result.refresh.error || t('common.failed'))
				}
				return t('models.refreshedCount', { n: result?.catalog?.count ?? 0 })
			})

			const toggle = (model, key, value) => run(() => postJson('/models', {
				action: 'toggle',
				id: model.key,
				[key]: value,
			}))

			return h('div', { className: 'dcbw-panel' }, [
				h('div', { className: 'dcbw-hint', key: 'intro' }, t('models.intro')),
				// The selector hides image capability until the switch is on, so a
				// user who never found the switch sees "this model cannot take
				// images" from the composer and has nothing to act on. Say where
				// the switch is, next to the list it controls.
				h('div', { className: 'dcbw-hint', key: 'imageHint' }, t('models.imageHint')),
				// The baseline catalog exists so the selector works before the first
				// refresh, but every multiplier in it is blank. Say so, instead of
				// letting a table of em-dashes imply upstream reported nothing.
				catalog.source !== 'official'
					? h('div', { className: 'dcbw-hint', key: 'snapshot' }, t('models.snapshotWarning'))
					: null,
				h('div', { className: 'dcbw-card', key: 'meta' }, [
					h('div', { className: 'dcbw-row', key: 'row' }, [
						h('div', { className: 'dcbw-grow', key: 'info' }, [
							h('div', { className: 'dcbw-hint', key: 'src' }, [
								`${t('models.source')}${t('common.titleSeparator')}`,
								catalog.source === 'official'
									? t('models.sourceOfficial')
									: t('models.sourceBuiltin'),
							].join('')),
							h('div', { className: 'dcbw-hint', key: 'up' },
								`${t('models.updatedAt')}${t('common.titleSeparator')}${formatTime(catalog.updatedAt)}`),
						]),
						h('button', {
							key: 'btn',
							type: 'button',
							className: 'dcbw-btn',
							'data-primary': 'true',
							disabled: busy,
							onClick: refresh,
						}, busy ? t('models.refreshing') : t('models.refresh')),
					]),
				]),
				models.length
					? h('div', { className: 'dcbw-models', key: 'list' }, models.map((model) => h('div', {
						key: model.key,
						className: 'dcbw-model',
						'data-off': model.enabled ? 'false' : 'true',
					}, [
						h('div', { className: 'dcbw-model-name', key: 'name' }, [
							h('span', { key: 'n' }, model.name),
							model.needUpgrade
								? h('span', {
									className: 'dcbw-tag',
									key: 'u',
									style: { marginLeft: '6px' },
								}, t('models.needUpgrade'))
								: null,
						]),
						h('span', {
							key: 'rate',
							className: 'dcbw-rate',
							'data-tone': rateTone(model),
							// The tooltip carries the upstream wording when there is one,
							// and says "not reported" when there is not — never the bare
							// label "积分倍率", which reads like a value that failed.
							title: model.rateText || t('models.rateUnknown'),
						}, model.rateToken || model.rateText || (model.free ? t('models.free') : '—')),
						h('div', {
							className: 'dcbw-model-meta',
							key: 'meta',
							// The number here is the window the harness was told, which is the
							// upstream's real window; the tooltip says how the plugin keeps
							// long conversations under the request-body cap.
							...(model.window ? { title: t('models.contextWindow') } : {}),
						}, [
							model.window ? `${Math.round(model.window / 1000)}K` : '',
							model.levels?.length ? ` · ${model.levels.join('/')}` : '',
						].join('')),
						h('div', { className: 'dcbw-row', key: 'switches' }, [
							h('span', { className: 'dcbw-hint', key: 'l1' }, t('models.enabled')),
							h(Switch, {
								key: 's1',
								on: model.enabled,
								label: `${model.name} ${t('models.enabled')}`,
								disabled: busy || model.needUpgrade,
								onChange: (on) => toggle(model, 'enabled', on),
							}),
							h('span', { className: 'dcbw-hint', key: 'l2' }, t('models.image')),
							h(Switch, {
								key: 's2',
								on: model.image,
								label: `${model.name} ${t('models.image')}`,
								disabled: busy || model.needUpgrade,
								onChange: (on) => toggle(model, 'image', on),
							}),
						]),
					])))
					: h('div', { className: 'dcbw-hint', key: 'empty' }, t('models.noModels')),
			])
		}

		/* ------------------------------------------------------------------ *
		 * Config tab
		 *
		 * The runtime switches the plugin reads per turn. Drafts are seeded from
		 * the EFFECTIVE values and only fields that differ from them are sent: a
		 * page visit must never rewrite a config-file value an operator set by
		 * hand. Bounds mirror index.js's readConfig(), so the page refuses the
		 * same numbers the backend would.
		 * ------------------------------------------------------------------ */

		const CONFIG_FIELDS = [
			{ key: 'maxConcurrent', min: 1, max: 8, step: 1 },
			{ key: 'busyWaitMs', min: 0, max: 120000, step: 500 },
			{ key: 'requestTimeoutSeconds', min: 30, max: 1800, step: 10 },
			{ key: 'autoRefreshMinutes', min: 0, max: 1440, step: 1 },
		]

		/** An empty draft means "leave the effective value alone". */
		function parseSettingNumber(field, raw) {
			const text = typeof raw === 'string' ? raw.trim() : ''
			if (!text) return { empty: true }
			const value = Number(text)
			if (!Number.isFinite(value)) return { invalid: true }
			if (value < field.min || value > field.max) return { invalid: true }
			return { value }
		}

		function seedSettingDrafts(settings) {
			const out = {}
			for (const field of CONFIG_FIELDS) {
				const value = settings?.[field.key]
				out[field.key] = typeof value === 'number' || typeof value === 'string'
					? String(value)
					: ''
			}
			return out
		}

		function ConfigTab(props) {
			const { data, busy, run } = props
			const settings = data?.settings ?? {}
			const defaults = data?.settingsDefaults ?? {}

			/*
			 * The effective values only change after a save/reset reloads the
			 * snapshot, so their signature is what re-seeds the drafts. Without
			 * that re-seed a successful save would leave the form showing the
			 * numbers from before the write.
			 */
			const signature = JSON.stringify(settings)
			const [drafts, setDrafts] = React.useState(seedSettingDrafts(settings))
			const [estimate, setEstimate] = React.useState(settings.estimateUsage !== false)
			const lastSignature = React.useRef(signature)
			React.useEffect(() => {
				if (lastSignature.current === signature) return
				lastSignature.current = signature
				setDrafts(seedSettingDrafts(settings))
				setEstimate(settings.estimateUsage !== false)
			}, [signature])

			/**
			 * `{ payload, errors }` from the current drafts. A field that is
			 * invalid is reported, not sent; the remaining valid changes still go
			 * in the same request.
			 */
			function collect() {
				const errors = {}
				const payload = {}
				for (const field of CONFIG_FIELDS) {
					const parsed = parseSettingNumber(field, drafts[field.key])
					if (parsed.empty) continue
					if (parsed.invalid) { errors[field.key] = true; continue }
					if (parsed.value !== Number(settings[field.key])) payload[field.key] = parsed.value
				}
				if (estimate !== (settings.estimateUsage !== false)) payload.estimateUsage = estimate
				return { errors, payload }
			}

			const { errors, payload } = collect()
			const dirty = Object.keys(payload).length > 0

			const save = () => run(async () => {
				// Recompute at click time: the rendered `payload` is only a hint
				// for the button state, the request must carry what is on screen.
				await postJson('/settings', collect().payload)
				return t('cfg.saved')
			})

			const reset = () => run(async () => {
				await postJson('/settings/reset', {})
				// run() reloads the snapshot on success, which re-seeds the drafts.
				return t('cfg.resetDone')
			})

			const numberField = (field, label, hint) => {
				const id = `dcbw-cfg-${field.key}`
				const hintId = `${id}-hint`
				const errId = `${id}-err`
				const invalid = errors[field.key] === true
				const fallback = defaults[field.key]
				return h('div', { className: 'dcbw-cfg-field', key: field.key }, [
					h('label', { className: 'dcbw-cfg-label', htmlFor: id, key: 'label' }, label),
					h('div', { className: 'dcbw-row', key: 'control' }, [
						h('input', {
							id,
							key: 'input',
							type: 'number',
							className: 'dcbw-input dcbw-cfg-num',
							value: drafts[field.key] ?? '',
							min: field.min,
							max: field.max,
							step: field.step,
							inputMode: 'numeric',
							placeholder: fallback === undefined ? '' : String(fallback),
							'aria-describedby': invalid ? `${hintId} ${errId}` : hintId,
							'aria-invalid': invalid ? 'true' : 'false',
							disabled: busy,
							onChange: (event) => {
								const next = event.target.value
								setDrafts((prev) => ({ ...prev, [field.key]: next }))
							},
						}),
						fallback === undefined
							? null
							: h('span', { className: 'dcbw-hint', key: 'default' },
								t('cfg.defaultValue').replace('{value}', String(fallback))),
					]),
					h('div', { className: 'dcbw-hint', id: hintId, key: 'hint' }, hint),
					invalid
						? h('div', { className: 'dcbw-err', key: 'err', id: errId, role: 'alert' }, t('cfg.invalid'))
						: null,
				])
			}

			const estimateOn = settings.estimateUsage !== false
			const path = (value) => (value ? String(value) : t('cfg.notSet'))

			return h('div', { className: 'dcbw-panel' }, [
				h('div', { className: 'dcbw-hint', key: 'intro' }, t('cfg.intro')),
				h('div', { className: 'dcbw-card', key: 'switches' }, [
					h('div', { className: 'dcbw-cfg-field', key: 'estimate' }, [
						h('label', { className: 'dcbw-cfg-toggle', htmlFor: 'dcbw-cfg-estimateUsage', key: 'label' }, [
							h('input', {
								id: 'dcbw-cfg-estimateUsage',
								key: 'check',
								type: 'checkbox',
								className: 'dcbw-cfg-check',
								checked: estimate,
								disabled: busy,
								'aria-describedby': 'dcbw-cfg-estimateUsage-hint',
								onChange: (event) => setEstimate(event.target.checked),
							}),
							h('span', { key: 'text' }, t('cfg.estimateUsage')),
						]),
						h('div', {
							className: 'dcbw-hint',
							id: 'dcbw-cfg-estimateUsage-hint',
							key: 'hint',
						}, t('cfg.estimateUsageHint')),
						h('div', { className: estimateOn ? 'dcbw-ok' : 'dcbw-hint', key: 'status' },
							estimateOn ? t('cfg.estimateOn') : t('cfg.estimateOff')),
					]),
					numberField(CONFIG_FIELDS[0], t('cfg.maxConcurrent'), t('cfg.maxConcurrentHint')),
					numberField(CONFIG_FIELDS[1], t('cfg.busyWaitMs'), t('cfg.busyWaitMsHint')),
					numberField(CONFIG_FIELDS[2], t('cfg.requestTimeoutSeconds'), t('cfg.requestTimeoutSecondsHint')),
					numberField(CONFIG_FIELDS[3], t('cfg.autoRefreshMinutes'), t('cfg.autoRefreshMinutesHint')),
				]),
				h('div', { className: 'dcbw-card', key: 'paths' }, [
					h('div', { className: 'dcbw-title', key: 'title' }, t('cfg.pathsTitle')),
					h('div', { className: 'dcbw-hint', key: 'hint' }, t('cfg.pathsHint')),
					h('div', { className: 'dcbw-list', key: 'rows' }, [
						h('div', { className: 'dcbw-hint', key: 'userDataDir' }, [
							`${t('cfg.userDataDir')}${t('common.titleSeparator')}`,
							h('span', { className: 'dcbw-cfg-path', key: 'v' }, path(settings.userDataDir)),
						]),
						h('div', { className: 'dcbw-hint', key: 'workspace' }, [
							`${t('cfg.workspace')}${t('common.titleSeparator')}`,
							h('span', { className: 'dcbw-cfg-path', key: 'v' }, path(settings.workspace)),
						]),
					]),
				]),
				h('div', { className: 'dcbw-row', key: 'actions' }, [
					h('button', {
						key: 'save',
						type: 'button',
						className: 'dcbw-btn',
						'data-primary': 'true',
						disabled: busy || !dirty,
						onClick: save,
					}, t('cfg.save')),
					h('button', {
						key: 'reset',
						type: 'button',
						className: 'dcbw-btn',
						disabled: busy,
						onClick: reset,
					}, t('cfg.reset')),
				]),
			])
		}

		/* ------------------------------------------------------------------ *
		 * Settings section
		 * ------------------------------------------------------------------ */

		function SettingsSection() {
			const [tab, setTab] = React.useState('account')
			const [data, setData] = React.useState(null)
			const [busy, setBusy] = React.useState(false)
			const [error, setError] = React.useState('')
			const [notice, setNotice] = React.useState('')
			/*
			 * Draft state lives here, above the tab body. The account panel
			 * unmounts when Models is selected, so keeping these in AccountsTab
			 * would throw away a typed cookie and rename drafts on every switch.
			 */
			const [cookie, setCookie] = React.useState('')
			const [drafts, setDrafts] = React.useState({})
			const [skipped, setSkipped] = React.useState([])
			const alive = React.useRef(true)
			const busyRef = React.useRef(false)
			// The language can change while the page is open (Host switch or the
			// pills below); re-render so every label is re-read through `t()`.
			const [, bumpLang] = React.useState(0)
			React.useEffect(() => onLangChange(() => bumpLang((version) => version + 1)), [])

			React.useEffect(() => {
				alive.current = true
				void load()
				return () => { alive.current = false }
			}, [])

			async function load() {
				try {
					const next = await getJson('/snapshot')
					if (alive.current) { setData(next); setError('') }
				} catch (cause) {
					if (alive.current) setError(cause?.message ?? t('common.failed'))
				}
			}

			/** One write at a time so two clicks cannot interleave state changes. */
			async function run(operation) {
				if (busyRef.current) return
				busyRef.current = true
				setBusy(true)
				setError('')
				setNotice('')
				try {
					const note = await operation()
					if (alive.current) {
						if (note) setNotice(String(note))
						await load()
					}
				} catch (cause) {
					if (alive.current) setError(cause?.message ?? t('common.failed'))
				} finally {
					busyRef.current = false
					if (alive.current) setBusy(false)
				}
			}

			const body = data === null
				? h('div', { className: 'dcbw-hint' }, t('common.loading'))
				: tab === 'account'
					? h(AccountsTab, {
						data, busy, run,
						cookie, setCookie,
						drafts, setDrafts,
						skipped, setSkipped,
					})
					: tab === 'config'
						? h(ConfigTab, { data, busy, run, reload: load })
						: h(ModelsTab, { data, busy, run })

			return h('div', { className: 'dcbw-root' }, [
				h(PluginStyle, { key: 'style' }),
				h('div', { className: 'dcbw-langbar', key: 'lang' }, [
					h('span', { key: 'label', className: 'dcbw-hint' }, LANG === 'zh' ? '语言' : 'Language'),
					h('button', {
						key: 'zh',
						type: 'button',
						className: 'dcbw-langbtn',
						'data-on': LANG === 'zh' ? 'true' : 'false',
						'aria-pressed': LANG === 'zh' ? 'true' : 'false',
						onClick: () => setLang('zh'),
					}, '中文'),
					h('button', {
						key: 'en',
						type: 'button',
						className: 'dcbw-langbtn',
						'data-on': LANG === 'en' ? 'true' : 'false',
						'aria-pressed': LANG === 'en' ? 'true' : 'false',
						onClick: () => setLang('en'),
					}, 'English'),
				]),
				h('div', { className: 'dcbw-tabs', key: 'tabs', role: 'tablist' }, [
					h('button', {
						key: 'account',
						type: 'button',
						role: 'tab',
						id: 'dcbw-tab-account',
						'aria-selected': tab === 'account' ? 'true' : 'false',
						'aria-controls': 'dcbw-panel',
						className: 'dcbw-tab',
						'data-on': tab === 'account' ? 'true' : 'false',
						onClick: () => setTab('account'),
					}, t('tab.account')),
					h('button', {
						key: 'models',
						type: 'button',
						role: 'tab',
						id: 'dcbw-tab-models',
						'aria-selected': tab === 'models' ? 'true' : 'false',
						'aria-controls': 'dcbw-panel',
						className: 'dcbw-tab',
						'data-on': tab === 'models' ? 'true' : 'false',
						onClick: () => setTab('models'),
					}, t('tab.models')),
					h('button', {
						key: 'config',
						type: 'button',
						role: 'tab',
						id: 'dcbw-tab-config',
						'aria-selected': tab === 'config' ? 'true' : 'false',
						'aria-controls': 'dcbw-panel',
						className: 'dcbw-tab',
						'data-on': tab === 'config' ? 'true' : 'false',
						onClick: () => setTab('config'),
					}, t('tab.config')),
				]),
				error
					? h('div', { className: 'dcbw-err', key: 'err', role: 'alert' }, [
						// The label says which kind of failure this is; the server's
						// message follows it. Both kinds keep a Retry button — a failed
						// refresh used to leave the old numbers with no way to try again.
						h('span', { key: 'msg', className: 'dcbw-grow' }, [
							data === null ? t('common.loadFailed') : t('common.refreshFailed'),
							t('common.titleSeparator'),
							error,
						].join('')),
						h('button', {
							key: 'retry',
							type: 'button',
							className: 'dcbw-btn',
							onClick: () => { setError(''); void load() },
						}, t('common.retry')),
					])
					: null,
				notice ? h('div', { className: 'dcbw-ok', key: 'ok', role: 'status' }, notice) : null,
				h('div', {
					key: 'body',
					role: 'tabpanel',
					/*
					 * One panel container is mounted at a time, so both tab
					 * buttons address this fixed id. The old per-tab id left the
					 * inactive tab pointing at an element that did not exist.
					 */
					id: 'dcbw-panel',
					'aria-labelledby': `dcbw-tab-${tab}`,
					tabIndex: -1,
				}, body),
			])
		}

		/* ------------------------------------------------------------------ *
		 * Settings jump
		 *
		 * The route from this plugin's composer readout to its **Settings
		 * section** (设置 → 豆包工作), mirroring dsh-connect-workbuddy.
		 *
		 * Two routes, best first:
		 *
		 * 1. **The settings shell's store seat** — one call, exact, no timing:
		 *    `slots.entries('sidebar.settings')[0].store.create().actions.openSection(id)`.
		 * 2. **Driving the chrome** — click the sidebar's settings trigger, wait
		 *    for the panel, click this plugin's nav row by label.
		 *
		 * Route 1's contract, read from the shipped host rather than assumed.
		 * `dsh-client-ui-settings-general` does:
		 *
		 *     const shellHandle = createSettingsShellStore();
		 *     const shellInstance = shellHandle.create();
		 *     const shellStore = { ...shellHandle, create: () => shellInstance };
		 *     ctx.slots.register({ name: 'sidebar.settings', store: shellStore, … })
		 *
		 * and the store is:
		 *
		 *     defineStore({
		 *       init: () => ({ open: false, activeId: void 0 }),
		 *       actions: {
		 *         open:        (d) => { d.open = true },
		 *         close:       (d) => { d.open = false; d.activeId = void 0 },
		 *         select:      (d, id) => { d.activeId = id },
		 *         openSection: (d, id) => { d.activeId = id; d.open = true },
		 *       },
		 *     })
		 *
		 * Three things follow, and all three are load-bearing:
		 *
		 *  - `create: () => shellInstance` PINS the seat to the shell's one live
		 *    instance. A bare handle would mint a private copy per `create()`,
		 *    and `openSection` on that copy would move a dialog nobody renders.
		 *  - `store` is a declared registration field (`StoredEntry.store?: StoreDecl`)
		 *    and `slots.entries(key)` is a documented service method, so reading
		 *    the seat is using the published contract, not reaching into internals.
		 *  - **Only `openSection(id)` answers this need.** A `settings.section`
		 *    registrant is handed just `close`; `settings.launcher` gets
		 *    `openSettings(sectionId?)` but only for its own trigger. Registering a
		 *    fake first-run onboarding step to obtain `openSection` would be far
		 *    more intrusive than reading a seat the shell published.
		 *
		 * The probe happens per PRESS, not during `apply`: the seat belongs to
		 * another bundle whose apply order is not ours to assume, and `entries()`
		 * answers `[]` for an undeclared slot — so a per-press probe is stateless
		 * and always current.
		 *
		 * Route 2 is kept because a shell line without the seat can still be
		 * driven through the DOM, and its known weakness (the nav row is matched
		 * by its localized label) cannot affect a host that has the seat.
		 *
		 * Route 2 is deliberately NARROW. A bare
		 * `button[aria-haspopup="dialog"][aria-expanded]` query is wrong on the
		 * shipped shell in two independent ways: the settings trigger is not the
		 * only dialog button on a page (the model picker is one too, so the press
		 * would open an unrelated menu), and this build does not even render the
		 * dialog trigger — `sidebar.settings` is occupied by the account menu,
		 * whose launcher opens Settings through a menu ITEM. So the trigger hunt
		 * stays inside the settings slot's own DOM anchor
		 * (`[data-slot="sidebar.settings"]`, the outlet's published seam); when
		 * nothing matches there, the route gives up instead of clicking a
		 * look-alike.
		 *
		 * Nothing here throws: every step runs from a click handler in a readout,
		 * where a throw would take out the whole panel rather than one button.
		 * ------------------------------------------------------------------ */

		/**
		 * The settings panel container.
		 *
		 * `data-shortcut-modal="settings"` is the shell's OWN attribute — its
		 * shortcut router keys off it to decide whether the open modal is the
		 * settings one — so it is far more stable than a class name, which is a
		 * CSS-module hash.
		 */
		const SETTINGS_PANEL_SELECTOR = '[data-shortcut-modal="settings"]'
		/**
		 * The settings trigger, scoped to the slot that owns it.
		 *
		 * `[data-slot]` is the outlet's documented addressable seam (every slot
		 * render site exposes `[data-slot="<key>"]`); scoping keeps the query off
		 * every other dialog button the page renders.
		 */
		const SETTINGS_TRIGGER_SELECTOR = '[data-slot="sidebar.settings"] button[aria-haspopup="dialog"][aria-expanded]'
		/** The shipped slot whose store seat is the settings shell's state handle. */
		const SETTINGS_SLOT = 'sidebar.settings'
		/**
		 * Budget for "panel mounted + nav row rendered": the panel mounts
		 * synchronously on the click, but the nav rows' labels wait for a locale
		 * snapshot, so a same-frame query is often one tick too early. Five
		 * attempts over ~300ms covers one layout pass while staying under the
		 * threshold where a press starts to feel ignored.
		 */
		const SETTINGS_RETRY_DELAYS_MS = [0, 60, 70, 80, 90]

		function openThroughStoreSeat(slots, sectionId) {
			if (!slots || typeof slots.entries !== 'function') return undefined
			let seat
			try {
				seat = slots.entries(SETTINGS_SLOT)[0]?.store
			} catch {
				return undefined
			}
			if (seat === null || typeof seat !== 'object') return undefined
			if (typeof seat.create !== 'function') return undefined
			try {
				const instance = seat.create()
				const openSection = instance?.actions?.openSection
				if (typeof openSection === 'function') {
					openSection(sectionId)
					return 'opened'
				}
				const open = instance?.actions?.open
				if (typeof open === 'function') {
					open()
					return 'shell'
				}
			} catch { /* an unusable seat is the same as no seat */ }
			return undefined
		}

		/**
		 * Find this plugin's nav row in an open settings panel.
		 *
		 * The shell draws the row as `button.navCell` with the localized label as
		 * its text, and exposes no row id in the DOM — so the label IS the seam.
		 * Scoping to `nav button` keeps a section's own content (which may hold
		 * buttons of its own) from being mistaken for the nav row.
		 */
		function findSectionRow(panel, label) {
			const want = String(label ?? '').trim()
			if (want === '') return undefined
			return Array.from(panel.querySelectorAll('nav button'))
				.find((button) => (button.textContent ?? '').trim() === want)
		}

		/**
		 * Open the settings panel and select this plugin's section.
		 *
		 * Route 2 clicks the trigger and has to wait a few ticks for the nav
		 * row, so the answer is asynchronous: the caller needs to know whether
		 * the panel actually opened before deciding to close its popover and
		 * claim success.
		 *
		 * @returns {Promise<boolean>} `true` when a route was taken; `false`
		 *   when the shell is unrecognisable or the nav row never appeared.
		 */
		function openPluginSettings(options) {
			const { slots, label } = options
			const sectionId = options.sectionId || 'dsh-connect-dbwork'
			if (openThroughStoreSeat(slots, sectionId) === 'opened') return Promise.resolve(true)
			const doc = globalThis.document
			if (!doc) return Promise.resolve(false)
			try {
				if (doc.querySelector(SETTINGS_PANEL_SELECTOR) === null) {
					const collapsed = Array.from(doc.querySelectorAll(SETTINGS_TRIGGER_SELECTOR))
						.find((button) => button.getAttribute('aria-expanded') !== 'true')
					if (collapsed === undefined) return Promise.resolve(false)
					collapsed.click()
				}
			} catch {
				return Promise.resolve(false)
			}
			return new Promise((resolve) => {
				let settled = false
				let remaining = SETTINGS_RETRY_DELAYS_MS.length
				const finish = (ok) => {
					if (settled) return
					settled = true
					resolve(ok)
				}
				for (const delay of SETTINGS_RETRY_DELAYS_MS) {
					try {
						globalThis.setTimeout(() => {
							if (settled) return
							remaining -= 1
							try {
								const panel = doc.querySelector(SETTINGS_PANEL_SELECTOR)
								const row = panel === null ? undefined : findSectionRow(panel, label)
								if (row !== undefined) {
									row.click()
									finish(true)
									return
								}
							} catch { /* keep trying until the budget runs out */ }
							if (remaining === 0) finish(false)
						}, delay)
					} catch {
						finish(false)
						return
					}
				}
			})
		}

		/* ------------------------------------------------------------------ *
		 * Composer pill
		 * ------------------------------------------------------------------ */

		/**
		 * The provider route of the composer's current model, read from the Host's
		 * own `modelSelection` projection.
		 *
		 * The wire shape is `{ lastUsed, next }` (`typert.host.js`): `lastUsed` is
		 * the selection behind the latest recorded request, `next` a later recorded
		 * pick. `next` wins because it is exactly what the model picker displays
		 * (`next ?? lastUsed` in client-ui-conversation's input shell).
		 *
		 * @param projection - the projection value, possibly undefined.
		 * @returns the provider route, or `undefined` when nothing is readable.
		 */
		function selectedProviderOf(projection) {
			const picked = projection?.next ?? projection?.lastUsed
			const provider = picked?.provider
			return typeof provider === 'string' && provider !== '' ? provider : undefined
		}

		/**
		 * Where the popover should sit for a trigger at `rect`.
		 *
		 * Clamped to the viewport on both axes: the trigger can be anywhere on
		 * the input bar, and a fixed-width panel opened from near the right edge
		 * (or from a narrow window) would otherwise hang off-screen with its
		 * controls unreachable.
		 *
		 * Opens upward by default (`up`), which is the long-standing position.
		 * When there is not enough room above, it flips below the trigger and
		 * `up` becomes false so the caller drops the translateY(-100%) shift.
		 */
		function popoverAnchor(rect) {
			const viewportWidth = globalThis.innerWidth || 0
			// Leave the same 8px breathing room on the right edge as on the left.
			const maxLeft = viewportWidth ? viewportWidth - POPOVER_WIDTH - POPOVER_GAP : rect.left
			const left = Math.max(POPOVER_GAP, Math.min(rect.left, maxLeft))
			const up = rect.top - POPOVER_HEIGHT >= POPOVER_GAP
			return {
				left,
				top: up ? rect.top - 6 : rect.bottom,
				up,
			}
		}

		function ComposerPill(props) {
			/*
			 * The readout belongs to the model in use: 豆包工作's credits and
			 * multipliers say nothing about any other provider, so while the picker
			 * points elsewhere the pill is not drawn and the poll stays parked.
			 * dsh-connect-workbuddy's credits gate is the shipped precedent for this
			 * same slot; registration stays unconditional (only rendering is gated).
			 *
			 * A host that hands this slot no `useProjection` cannot be asked, so such
			 * a host keeps the old always-visible readout instead of losing it.
			 */
			const useProjection = props?.useProjection
			const projection = typeof useProjection === 'function' ? useProjection('modelSelection') : undefined
			// The readout is drawn by the Host's input bar; follow a language change.
			const [, bumpLang] = React.useState(0)
			React.useEffect(() => onLangChange(() => bumpLang((version) => version + 1)), [])
			const showForModel = typeof useProjection === 'function'
				? selectedProviderOf(projection) === PROVIDER
				: true
			const [data, setData] = React.useState(null)
			const [open, setOpen] = React.useState(false)
			const [anchor, setAnchor] = React.useState(null)
			const [settingsFailed, setSettingsFailed] = React.useState(false)
			const [settingsBusy, setSettingsBusy] = React.useState(false)
			const buttonRef = React.useRef(null)
			// State flags update on the next render; a ref catches two clicks in
			// the same frame before the busy class is applied.
			const settingsBusyRef = React.useRef(false)
			/*
			 * The popover is portaled to `document.body`, so it is NOT a descendant
			 * of the trigger button. The outside-click listener below must know
			 * about it explicitly — otherwise pressing any control inside the panel
			 * (the new settings button) fires `mousedown` first, unmounts the panel,
			 * and the `click` never lands on the button.
			 */
			const popRef = React.useRef(null)

			React.useEffect(() => {
				if (!showForModel) return undefined
				let stopped = false
				let timer
				let reading = false
				/*
				 * A background tab throttles timers and a sleeping machine misses
				 * them outright, so a 60s poll can be minutes stale right after the
				 * user comes back. Focus/visibility below refetch at once and push
				 * the next tick out, instead of waiting for a stale deadline.
				 *
				 * Only one request can be in flight (`reading`): focus can fire
				 * repeatedly and bursty reads would queue against the plugin's
				 * single-flight coalescing.
				 */
				const read = async () => {
					if (reading) return
					reading = true
					try {
						const next = await getJson('/pill')
						if (!stopped) setData(next)
					} catch {
						// The plugin may be stopped; silence beats an error in the composer.
					} finally {
						reading = false
					}
				}
				const schedule = (delay) => {
					if (stopped) return
					timer = globalThis.setTimeout?.(() => {
						void read()
						schedule(60000)
					}, delay)
				}
				const refreshNow = () => {
					if (stopped) return
					if (timer) globalThis.clearTimeout?.(timer)
					void read()
					schedule(60000)
				}
				const onVisibility = () => {
					if (document.visibilityState === 'visible') refreshNow()
				}
				void read()
				schedule(60000)
				globalThis.addEventListener?.('focus', refreshNow)
				document.addEventListener?.('visibilitychange', onVisibility)
				return () => {
					stopped = true
					if (timer) globalThis.clearTimeout?.(timer)
					globalThis.removeEventListener?.('focus', refreshNow)
					document.removeEventListener?.('visibilitychange', onVisibility)
				}
			}, [showForModel])

			/*
			 * Switching the model picker away from this provider must not leave
			 * the old panel floating: the pill disappears, so its popover would
			 * hover over the composer with no trigger to close it.
			 */
			React.useEffect(() => {
				if (!showForModel) {
					setOpen(false)
					setAnchor(null)
				}
			}, [showForModel])

			React.useEffect(() => {
				if (!open) return undefined
				const onDown = (event) => {
					if (buttonRef.current && buttonRef.current.contains(event.target)) return
					if (popRef.current && popRef.current.contains(event.target)) return
					setOpen(false)
				}
				const onKey = (event) => { if (event.key === 'Escape') setOpen(false) }
				document.addEventListener('mousedown', onDown)
				document.addEventListener('keydown', onKey)
				return () => {
					document.removeEventListener('mousedown', onDown)
					document.removeEventListener('keydown', onKey)
				}
			}, [open])

			React.useEffect(() => {
				if (!open) return undefined
				const panel = popRef.current
				const previous = globalThis.document?.activeElement
				try { panel?.focus?.({ preventScroll: true }) } catch { /* best effort */ }
				return () => {
					// Give focus back to the trigger so Escape/close does not strand it
					// on an unmounted node.
					try { previous?.focus?.({ preventScroll: true }) } catch { /* ignore */ }
				}
			}, [open])

			/*
			 * A resize while the panel is open invalidates the stored anchor:
			 * the trigger moves and the clamp changes, so the panel would sit
			 * over the composer's controls. One listener, only while open.
			 */
			React.useEffect(() => {
				if (!open) return undefined
				const reposition = () => {
					const rect = buttonRef.current?.getBoundingClientRect()
					if (rect) setAnchor(popoverAnchor(rect))
				}
				globalThis.addEventListener?.('resize', reposition)
				return () => globalThis.removeEventListener?.('resize', reposition)
			}, [open])

			// A closed panel keeps no anchor: leaving one behind would let a
			// stale position be reused after the input bar has moved (provider
			// switch, window resize while hidden).
			React.useEffect(() => {
				if (!open) setAnchor(null)
			}, [open])

			if (!showForModel || !data?.hasAccount) return null

			const remaining = data.remaining
			const label = typeof remaining === 'number'
				// English inflects: "1 credit", "5 credits". Chinese does not.
				? `${formatNumber(remaining)} ${remaining === 1 ? t('composer.remainingOne') : t('composer.remaining')}`
				// A bare word reads like a broken label; the panel shows the same
				// reading as an em dash, so the pill says the same thing.
				: `${t('composer.remaining')} —`
			// A missing reading must not render as "not checked in": unknown and
			// negative are different facts. The panel prints an em dash until the
			// server confirms it knows, matching the settings page.
			const checkinKnown = data.checkinKnown === true
			const checkinText = checkinKnown
				? data.checkedIn
					? t('composer.checkedIn')
					: t('composer.notCheckedIn')
				: '—'

			const toggle = () => {
				if (open) {
					setOpen(false)
					return
				}
				const rect = buttonRef.current?.getBoundingClientRect()
				setAnchor(rect ? popoverAnchor(rect) : null)
				// A failed attempt is about the previous press, not this panel.
				setSettingsFailed(false)
				setOpen(true)
			}

			const rows = [
				h('div', { className: 'dcbw-pop-row', key: 'a' }, [
					h('span', { key: 'k' }, t('composer.account')),
					h('span', { key: 'v' }, data.accountLabel || '—'),
				]),
				h('div', { className: 'dcbw-pop-row', key: 'r' }, [
					h('span', { key: 'k' }, t('credits.remaining')),
					// A null remainder is "not reported", never zero.
					h('span', { key: 'v' }, formatNumber(remaining)),
				]),
			]
			if (typeof data.windowTotal === 'number') {
				rows.push(h('div', { className: 'dcbw-pop-row', key: 'w' }, [
					h('span', { key: 'k' }, data.windowName || t('credits.quotaWindow')),
					h('span', { key: 'v' }, [
						formatNumber(data.windowRemaining),
						' / ',
						formatNumber(data.windowTotal),
					].join('')),
				]))
			}
			if (data.quotaUpdatedAt) {
				rows.push(h('div', { className: 'dcbw-pop-row', key: 'u' }, [
					h('span', { key: 'k' }, t('credits.updatedAt')),
					h('span', { key: 'v' }, formatTime(data.quotaUpdatedAt)),
				]))
			}
			/*
			 * Points is a separate allowance from the quota window, and an account
			 * with no program reports an empty list rather than zero — say "none"
			 * instead of drawing a zero balance.
			 */
			if (data.pointsAvailable === false) {
				rows.push(h('div', { className: 'dcbw-pop-row', key: 'pt' }, [
					h('span', { key: 'k' }, t('credits.points')),
					h('span', { key: 'v' }, t('credits.noPoints')),
				]))
			} else if (typeof data.pointsRemaining === 'number') {
				rows.push(h('div', { className: 'dcbw-pop-row', key: 'pt' }, [
					h('span', { key: 'k' }, t('credits.points')),
					// No rows means no points program for this account, not a zero balance.
					h('span', { key: 'v' }, data.pointsCount
						? formatNumber(data.pointsRemaining)
						: t('credits.noPoints')),
				]))
			}
			rows.push(h('div', { className: 'dcbw-pop-row', key: 'c' }, [
				h('span', { key: 'k' }, t('credits.checkin')),
				h('span', { key: 'v' }, [
					checkinText,
					// The streak is only as trustworthy as the reading it came with.
					checkinKnown && typeof data.continuousDays === 'number'
						? ` · ${formatDays(data.continuousDays)}`
						: '',
				].join('')),
			]))
			if (data.poolEnabled && data.accountCount > 0) {
				// English inflects the count; Chinese uses the same measure word.
				const accounts = data.accountCount === 1 ? t('composer.accountOne') : t('composer.accounts')
				rows.push(h('div', { className: 'dcbw-pop-row', key: 'p' }, [
					h('span', { key: 'k' }, t('composer.pool')),
					h('span', { key: 'v' }, `${data.accountCount} ${accounts}`),
				]))
			}

			/*
			 * Closing on success is part of the job: the panel is portaled to
			 * `document.body` and floats over the composer, so once the settings
			 * dialog opens the readout would otherwise sit on top of it. Opening
			 * Settings and leaving the popover behind is worse than no button.
			 *
			 * A press that changes nothing on screen reads as a broken button, so
			 * an unreachable host sets the panel's own error line instead of
			 * doing nothing quietly.
			 */
			const openSettings = async () => {
				/*
				 * While this runs the press has no visible effect yet — the panel
				 * may still be waiting for the settings shell's nav row. Marking
				 * the button busy prevents a double press from opening two paths.
				 */
				if (settingsBusyRef.current) return
				settingsBusyRef.current = true
				setSettingsBusy(true)
				setSettingsFailed(false)
				let opened = false
				try {
					opened = await openPluginSettings({
						slots: props?.slots,
						label: t('title'),
						sectionId: 'dsh-connect-dbwork',
					})
				} catch {
					// A throwing host is a failed jump, not a crashed panel.
					opened = false
				} finally {
					settingsBusyRef.current = false
					setSettingsBusy(false)
				}
				// Success closes the popover (it would float over the settings
				// dialog); failure leaves it open so the error line and its Retry
				// button stay reachable — a message that vanishes with the panel
				// is indistinguishable from a dead button.
				if (opened) setOpen(false)
				else setSettingsFailed(true)
			}

			const footer = [
				h('div', { className: 'dcbw-pop-foot', key: 'foot' }, [
					h('button', {
						key: 'settings',
						type: 'button',
						className: 'dcbw-pop-settings',
						title: t('composer.openSettingsHint'),
						disabled: settingsBusy,
						'aria-busy': settingsBusy ? 'true' : 'false',
						onClick: openSettings,
					}, [
						h('svg', {
							key: 'icon',
							className: 'dcbw-pop-settings-icon',
							viewBox: '0 0 16 16',
							width: 12,
							height: 12,
							fill: 'none',
							'aria-hidden': 'true',
							focusable: 'false',
						}, [
							h('path', {
								key: 'c',
								d: 'M8 10.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z',
								stroke: 'currentColor',
								strokeWidth: 1.5,
							}),
							h('path', {
								key: 'g',
								d: 'M12.9 9.6a1.2 1.2 0 0 0 .24 1.32l.04.04a1.4 1.4 0 1 1-1.98 1.98l-.04-.04a1.2 1.2 0 0 0-1.32-.24 1.2 1.2 0 0 0-.72 1.1v.12a1.4 1.4 0 1 1-2.8 0v-.07a1.2 1.2 0 0 0-.78-1.1 1.2 1.2 0 0 0-1.32.24l-.04.04a1.4 1.4 0 1 1-1.98-1.98l.04-.04a1.2 1.2 0 0 0 .24-1.32 1.2 1.2 0 0 0-1.1-.72h-.12a1.4 1.4 0 1 1 0-2.8h.07a1.2 1.2 0 0 0 1.1-.78 1.2 1.2 0 0 0-.24-1.32l-.04-.04a1.4 1.4 0 1 1 1.98-1.98l.04.04a1.2 1.2 0 0 0 1.32.24h.05a1.2 1.2 0 0 0 .72-1.1v-.12a1.4 1.4 0 1 1 2.8 0v.07a1.2 1.2 0 0 0 .72 1.1 1.2 1.2 0 0 0 1.32-.24l.04-.04a1.4 1.4 0 1 1 1.98 1.98l-.04.04a1.2 1.2 0 0 0-.24 1.32v.05a1.2 1.2 0 0 0 1.1.72h.12a1.4 1.4 0 1 1 0 2.8h-.07a1.2 1.2 0 0 0-1.1.72Z',
								stroke: 'currentColor',
								strokeWidth: 1.5,
								strokeLinecap: 'round',
								strokeLinejoin: 'round',
							}),
						]),
						h('span', { key: 'label', className: 'dcbw-pop-settings-label' }, t('composer.openSettings')),
					]),
				]),
				settingsFailed
					? h('div', {
						className: 'dcbw-pop-error',
						key: 'err',
						role: 'alert',
					}, [
						h('span', { key: 'text', className: 'dcbw-pop-error-text' },
							t('composer.openSettingsFailed')),
						h('button', {
							key: 'retry',
							type: 'button',
							className: 'dcbw-pop-retry',
							disabled: settingsBusy,
							onClick: () => { void openSettings() },
						}, t('common.retry')),
					])
					: null,
			]

			const popover = open && anchor
				? ReactDOM.createPortal(h('div', {
					ref: popRef,
					className: 'dcbw-pop',
					// The panel is portaled OUT of the trigger's subtree, so it has to
					// announce itself as a dialog and take focus when it opens —
					// otherwise keyboard and screen-reader users can never reach the
					// settings button inside it.
					role: 'dialog',
					'aria-label': t('composer.open'),
					tabIndex: -1,
					style: {
						left: `${anchor.left}px`,
						top: `${anchor.top}px`,
						// The anchor's `top` is already the visible edge in both
						// directions, so the shift only exists while opening upward.
						transform: anchor.up ? 'translateY(-100%)' : 'none',
					},
				}, rows.concat(footer)), document.body)
				: null

			return h(React.Fragment, null, [
				h('style', { key: 'style', 'data-plugin': 'dsh-connect-dbwork-pop' }, CSS),
				h('div', { className: 'dcbw-pill', key: 'pill' }, [
					h('button', {
						key: 'btn',
						ref: buttonRef,
						type: 'button',
						className: 'dcbw-pill-btn',
						title: t('composer.open'),
						// Screen readers need the reading itself in the accessible
						// name; the visible text alone omits the goal of the button.
						'aria-label': `${t('composer.open')} ${label}`,
						'aria-haspopup': 'dialog',
						'aria-expanded': open ? 'true' : 'false',
						onClick: toggle,
					}, label),
				]),
				popover,
			])
		}

		/* ------------------------------------------------------------------ *
		 * Registration
		 * ------------------------------------------------------------------ */

		return {
			name: 'dsh-connect-dbwork-client',
			inject: ['slots'],
			apply(ctx) {
				const disposers = []

				/*
				 * The Host's locale service is reachable only from an applied
				 * context. Adopt it unless the user pinned a language by hand.
				 */
				const adoptHostLang = () => {
					// An explicit pick (the pills in Settings) outranks the Host for
					// good: re-adopting on a Host switch would undo the user's choice.
					if (langExplicit()) return
					const fromHost = hostLang(ctx)
					if (fromHost && fromHost !== LANG) {
						LANG = fromHost
						relayout()
					}
				}
				adoptHostLang()

				/*
				 * `hostLang` only samples `<html lang>` / `navigator.language`,
				 * so a Host switch made after boot would never be noticed. The
				 * locale runtime publishes snapshots; subscribe when the context
				 * exposes it and skip silently on Hosts that do not, so this stays
				 * an enhancement rather than a hard dependency.
				 */
				try {
					const locale = ctx.get?.('locale')
					const applyLocale = (snapshot) => {
						// Subscribers normally receive the snapshot; ask the service
						// when a Host calls back with nothing.
						const value = snapshot ?? locale?.getSnapshot?.()
						const active = typeof value === 'string'
							? value
							: value?.active ?? value?.locale
						if (langExplicit()) return
						const next = mapLang(active)
						if (next && next !== LANG) {
							LANG = next
							relayout()
						}
					}
					if (typeof locale?.subscribe === 'function') {
						const stop = locale.subscribe(applyLocale)
						if (typeof stop === 'function') disposers.push(stop)
					} else if (typeof locale?.onChange === 'function') {
						const stop = locale.onChange(applyLocale)
						if (typeof stop === 'function') disposers.push(stop)
					}
				} catch { /* no locale service on this Host: polling below still works */ }

				/*
				 * The locale runtime syncs `<html lang>` on its own schedule, which
				 * can land after this bundle is evaluated: look again once the boot
				 * has settled instead of trusting whatever existed at module load.
				 */
				const langTimers = []
				for (const delay of [0, 300, 1200]) {
					const timer = globalThis.setTimeout?.(adoptHostLang, delay)
					if (timer) langTimers.push(timer)
				}
				disposers.push(() => {
					for (const timer of langTimers) globalThis.clearTimeout?.(timer)
				})

				const section = () => ctx.slots.register({
					name: 'settings.section',
					id: 'dsh-connect-dbwork',
					order: 36,
					label: () => t('title'),
				}, SettingsSection)

				const pill = () => ctx.slots.register({
					name: 'conversation.input.right',
					id: 'dsh-connect-dbwork-pill',
					order: 4,
					/*
					 * The pill needs the slot service to reach the settings shell's
					 * store seat (see Settings jump). Handing it over as an injected
					 * prop keeps the component itself free of a module-level capture,
					 * which would outlive a disposed registration.
					 */
					inject: () => ({ slots: ctx.slots }),
				}, ComposerPill)

				disposers.push(ctx.slots.inject('settings.section', section))
				disposers.push(ctx.slots.inject('conversation.input.right', pill))

				ctx.effect(() => () => {
					for (const dispose of disposers) {
						try { dispose?.() } catch { /* already gone */ }
					}
				}, 'dsh-connect-dbwork: slot registrations')
			},
		}
	},
})
