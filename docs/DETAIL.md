# dsh-connect-dbwork

把本机登录的 **豆包工作** 接进 DeepSeek Harness 的模型选择器：模型清单按上游目录刷新，积分倍率由上游给出，支持逐模型图片输入开关、多账号与账号池自动换号，并在设置页与输入框里提供只读的积分读数。

## 它做什么

- **模型选择器里出现豆包工作的模型。** 清单按上游目录刷新；拿不到时依次退到磁盘缓存、内置快照，所以刷新失败不会让选择器变空。
- **倍率完全由上游给出。** 豆包把倍率放在模型条目的标签文案里，插件只解析这段文案，并把上游打印的那一段原样做成徽章（`0.80x` 不会变成 `0.8x`）。上游没给就显示 `—`，从不补一个数字。
- **逐模型的图片输入开关。** 默认开启，模型即可接收图片；某个模型不吃图片时再单独关掉。默认开是因为 DSH 只对声明了图片能力的模型放行图片，而豆包上游的模型菜单里没有任何图片能力字段可查，所以按 WorkBuddy 插件的做法让开关默认开启、用逐模型关闭来兜底。
- **多账号与账号池。** 池成员显式勾选，默认一个都不含。
- **只读的积分读数。** 设置页有额度与签到状态，输入框里有一颗胶囊式的积分读数。

## 账号从哪来

三条路，都不需要装额外的东西：

1. **从本机豆包客户端读取**（推荐）。点一下就把客户端里的登录态读出来，包括 `sessionid`、CSRF token 和设备标识。客户端开着也能读——它把 Cookie 库锁住了，插件会先复制一份再解析。Windows 上主密钥来自当前用户的 DPAPI，macOS 上来自登录钥匙串里的 `豆包工作 Safe Storage`。
2. **从客户端调试端口读取（兜底）。** 客户端以 `--remote-debugging-address=127.0.0.1 --remote-debugging-port=19226` 启动时，插件直接向这个端口要 Cookie。这样凭据不离开客户端自己的进程，也绕过了「钥匙串读不出来」的情况（重签名、被沙箱化的构建）。点第一个按钮时先用第 1 条，读不到才试这一条；单独点「调试端口导入」就只用它。

   调试端口没有任何鉴权，能连上的进程就能拿走会话，所以插件只连回环地址，带账号密码、路径或查询参数的地址一律拒绝。
3. **粘贴 Cookie。** 在已登录的 `www.doubao.com` 页面里复制 Cookie 请求头，粘进来保存。至少要有 `sessionid`。

读到的账号存进插件自己的状态文件（`$DSH_HOME/.doubaowork.cn.json`，权限 600），此后与客户端解耦：客户端退出登录、切号、甚至卸载，已导入的账号照常工作。只有服务端让 Cookie 过期了才需要重新登录一次。

某个配置读不出来时，页面会把原因逐条列出来——占用、没有会话、app-bound 加密各不相同，处理方式也不同。

## 账号池怎么工作

池成员是**显式勾选**的，默认一个都不含——开关打开但没人被勾选时，仍然用当前账号，免得误点一下就把所有请求弄失败。

- **池关着**：当前选中的账号服务所有请求。
- **池开着**：勾选的账号按顺序轮流服务。某个账号登录失效、被要求人工验证、被限流或触发风控时，**这一次请求**自动换下一个账号，失败的账号进冷却（失效 12 小时、验证 30 分钟、限流 3 分钟、风控 6 小时），不会在紧循环里反复撞。
- **并发按账号串行**：同一个账号同时只跑一条流；换号时优先挑「这个对话线程上次用的账号」，避免同一账号两条流互相截断，也避免接到别的账号名下的线程。
- **风控只换号，不在同一账号上重试。** `710022004` 是设备级标记，只有回客户端手动验证才清得掉；被标记期间每发一次请求都是又一次计数，重试等于把冷却时间越拖越长。
- **网络错误和上游格式错误不换号。** 那跟账号无关，换一个账号只会再失败一次，所以直接把错误交给用户看。

设置页的「清除冷却并重试」会把所有冷却清掉并立刻重读积分、点数与签到，方便你处理完验证 / 重新登录后马上看到是否恢复。

## 上下文与对话续接：300K 是能真用上的

早期的做法是每轮把整段对话摊成**一条**提示词发上去（插件无状态，`client_meta.conversation_id` 恒为空、`need_create_conversation: true`）。这条路撞死的是一道**字节墙**：请求体里的提示词文本最多 262,144 UTF-8 字节（256 KiB），超限答复是 `710020202 "common invalid param"`。实测 262,144 个 ASCII 字节通过、262,145 被拒——限制的是编码后的字节数，不是 token、也不是字符数，所以中文写满时大约 217 KB 就到顶，300K 声明的窗口永远碰不到边。

原生客户端不会撞墙，因为它不上传历史：每轮只发一条新消息 + 服务端上次给的会话号，历史在服务端按会话累积，300K 由服务端组装上下文时用。插件现在走的是同一条路（服务端线程续接）：

- **线程号从 ACK 帧拿。** `SSE_ACK` 的 `ack_client_meta.conversation_id` 就是这个聊天在服务端的线程号（`lib/upstream.mjs` 的 `conversationIdOf()`）。续接时请求体里 `need_create_conversation: false`、`client_meta.conversation_id` 填它。
- **线程按 transcript 形状识别。** 宿主没有给插件 `sessionId`，所以线程只能从对话形状推断：`lib/session.mjs` 的 `sessionKeyOf()` 取**第一条用户消息**做 sha256（不是 `messages[0]`——系统提示词跨会话相同，会把所有会话并成一条），`isContinuation()` 要求「首条用户消息相同 + 消息条数变多 + 系统/工具指纹一致」，`continuationDelta()` = `messages.slice(state.messageCount)`。记住的 `messageCount` 是 `messages.length + 1`（+1 是这轮的回答，服务端存双边）。
- **任何疑问都退回整段重发。** 线程 7 天过期、最多 256 条（LRU）；系统提示词或工具集变了（`instructionsFingerprint()`）开新线程；这一轮带图片也开新线程。续接被 `710020202` 拒绝（线程过期/被删）时，如果还没收到任何 chunk，插件会忘掉线程、把整段对话重发一遍——同一轮内自愈，用户看不到失败。
- **窗口回到真实值。** `lib/catalog.mjs` 不再把窗口压到 128k：续接后每轮只发增量，256 KiB 不再约束历史累积，声明真实窗口（300k/256k）才能让宿主的自动压缩按真实容量工作。之前的 128k 是为了让压缩在字节墙之前触发，现在那件事由下面的预算兜底。
- **线程预检：用不上的线程不硬续。** 豆包没有「查会话元数据」的接口（参考实现里也只有 chat / launch / quota / menu 四个端点），所以没法在续接前先探一下线程还在不在。能做的是把判断放在本地、并且尽量准：**登录失效、要求验证、限流、风控**这四类拒绝都发生在请求被受理之前，服务端线程没被动过，可以继续用它；而只要收到过内容、收到过 ACK、连接中途断了或被中止，服务端可能已经消费掉这次续接、存下的 `messageCount` 就只是猜测——这时插件会主动忘掉线程（`lastTurn.threadDropped` 记原因：`failed` / `aborted` / `truncated`），下一轮整段重发。另外若服务端 ACK 回的线程号和请求续接的不是同一个（说明旧线程已失效、服务端另起了新线程），插件把新号记下来（`lastTurn.threadReplaced`）而不是继续用旧号，省掉下一轮必然失败的尝试。

同一堵墙还有三道保险：

1. **发请求前按字节预算裁剪。** `lib/prompt.mjs` 的 `fitUnderBudget()` 以 236,000 字节为预算（留出 JSON 信封与 id 的余量），从最早的对话开始丢，保留最新的一轮；单条消息自己就超预算时，从它的头部裁字、保留尾部的提问；被丢掉的条数写进提示词首行「更早的 N 条对话因长度限制已省略」，模型不会误以为自己看过全部历史。
2. **续接被拒就在本轮回退。** 见上面「任何疑问都退回整段重发」。
3. **流内被拒要重标成宿主认得的错误。** 就算字节墙以 `STREAM_ERROR` 形式在流里到达，`710020202` 也会被重标成 `CONTEXT_WINDOW_EXCEEDED`，并带英文前缀 `context window exceeded:`——宿主的溢出识别是一组只匹配英文措辞的正则，纯中文的说法一条都匹配不到。宿主收到这个 code 会走 `agent/request-error` → 上下文溢出压缩 → 重试（`dsh-compaction-basic` 的 `maxOverflowRetries` 上限内）。

`/diagnostics` 里几个字段能直接看出续接是否在起作用：`prompt` 是上一轮的提示词字节数与上限，`lastTurn.continuation` 为 `true` 说明这轮走的是续接、`lastTurn.sent` 是实际发上去的消息条数（续接时应该只有一两条），`lastTurn.threadDropped` / `threadReplaced` 表示这轮线程被预检丢弃或被服务端替换（见上），`sessions` 是线程表的状态。若某条线程在服务端失效，插件会在下一次续接失败时自动重发并换新线程，不需要手动清理。

## 积分、点数与签到：为什么是只读

额度读的是 `/alice/commerce/sale/subscription/quota/summary/`，点数读的是 `/alice/office/skills/points/get`，签到状态读的是活动详情里的 `daily_checkin` 节点。三者都只读。

**点数请求体不能省。** 上游要求 `{"entrypoint_types":["global","thread"]}`；发空 body 会稳定回 `710010202`（业务参数错误），看起来像「账号没有点数」，其实只是没问对问题。拿到 `code:0` 但 `points` 与 `connectors` 都是空数组时，才算真的没有点数活动。

点数一行因此有三态，不要合并成两种：还没读过 → `—`；读到了但两个数组都空 → 「该账号暂无点数活动」；有行 → 「点数余额 N」。把「没有点数项目」画成 `0`，会让人以为点数花光了。

「点数余额」这一行下面是逐条明细：`points[]`（技能点数）与 `connectors[]`（发放方）行结构相同，合并成一个列表展示，每条给标题、`已用 / 总量`（上游只报了一项时就只报那一项）、到期时间（秒与毫秒都吃，`< 1e11` 视为秒）。合计同时包含两类行——只算 `points[]` 会少算发放方那份。

![没有点数活动](images/points-empty.png)

![有点数余额](images/points-filled.png)

**插件不会代你签到**，原因不是保守：网页会话签不了，而且试图代签失败会把当天的额度直接作废——实测拿到 `710010702` 之后，客户端里再点签到会提示「当前暂不符合领取条件」，当天就没法补了。所以这里只显示「今日已签 / 今日未签 · 连续 N 天」，要签到请去豆包客户端点。

上游没报的金额显示 `—`，不显示 `0`：把「没报」画成「用完」会让人以为额度见底。

## 设置页的三个 tab

- **账号**：导入 / 粘贴账号、切换当前账号、重命名、移除（有确认）、账号池开关与成员勾选、积分 / 点数 / 签到读数。
- **模型**：目录来源与刷新时间、每个模型的倍率徽章、上下文与推理档位、两个开关（显示 / 图片输入）。
- **配置**：把 `maxConcurrent`、`busyWaitMs`、`requestTimeoutSeconds`、`autoRefreshMinutes`、`estimateUsage` 五个键做成表单，每项显示「默认值（来自 config）」与当前生效值，保存即生效（并发闸门与请求超时都是每次使用时现读，不用重启），「恢复默认」清掉全部覆盖项。合法性在服务端校验：越界的值整项丢弃并回到 `rejected` 列表（页面在对应字段上标红），不会被悄悄夹到边界；覆盖项只存进状态文件的 `settings` 字段，缺席的键继续用 config 里的值——所以升级后新加的默认值仍然会流下来。

输入框右侧的胶囊式读数点开后显示账号、剩余积分、点数余额、对应额度窗口、签到状态与读数更新时间，右下角「⚙ 设置」直接跳到本插件的设置页（优先走设置外壳的 store 座位 `openSection(id)`，取不到时退回点击侧栏设置触发器再点本插件那一行）。胶囊每 60 秒读一次本地状态，额度与点数超过 90 秒才回上游刷新。

**胶囊只在你用豆包工作的模型时出现。** 它显示的是豆包工作账号的额度，跟别的 provider 没关系，所以模型选择器指向别的模型时，胶囊既不绘制也不再发 `/pill` 请求。判断依据是宿主自己的 `modelSelection` 投影：`conversation.input.right` 槽把 `useProjection` 直接递进来，`(projection.next ?? projection.lastUsed).provider` 就是选择器当前显示的 provider（`next` 是刚选中还没被请求用掉的，`lastUsed` 是上一次请求用的），等于 `doubaowork` 才画。注册始终是无条件的，门控只在渲染这一层——这和 dsh-connect-workbuddy 的积分门控是同一套做法。宿主万一带不动这个投影（槽没给 `useProjection`），插件退回「有账号就一直显示」的旧行为，而不是把读数彻底弄没。

![浮层与设置入口](images/popover-settings.png)

### 语言

设置页顶部有「中文 / English」两个小按钮。默认不猜：先读宿主的 locale 服务（`ctx.get('locale')`，也就是宿主界面自己用的那份），读不到再看 `<html lang>`（宿主 locale runtime 会把它同步成 `zh-CN`），最后才退到浏览器语言；三处都给不出结论时保持中文，不做「fallback 到英文」这种事——因为客户端 bundle 是在宿主启动早期被求值的，那一刻 `<html lang>` 可能还没同步，只信一次快照就会把中文界面判成英文。因此 `apply()` 里会重新判一次，并在启动后的 0 / 300 / 1200 毫秒各补看一次。

用户手动点过按钮之后，选择写进 `localStorage['dsh-connect-dbwork.lang']`，并记一个 `dcbw:lang-explicit` 标记：有此标记时固定用用户的选择、不再跟随宿主语言；没有标记时继续跟随（宿主非中文一律落到 English，不做第三语言）。注册 `settings.section` 时会订阅 `ctx.get('locale')` 的 `subscribe` / `onChange`（取不到就静默跳过），宿主切换语言不需要刷新页面；另保留 0 / 300 / 1200 毫秒三次迟到采样兜底。设置页与输入框胶囊同时生效（通过模块内的 language 监听刷新重渲染）。

## 和宿主契约对齐的地方

这些是「不写就像能用、写少了在别处炸」的部分，逐条都按宿主源码核过：

- **用量必须单独成块；上游可能根本不报。** 宿主只在 `{ type: 'usage', usage }` 这种块上读计量（`chunk.usage`），挂在 `finish` 上的 `usage` 会被直接忽略——所以把 usage 挂在 `finish` 的版本里每一轮豆包回答都「没有 token」，这一条是宿主没读。插件在 `finish` 之前发独立的 `usage` 块，字段是宿主自己的 `TokenUsage`：`inputTokens`（**不含**缓存命中部分）、`outputTokens`、`totalTokens`、`cacheReadTokens` / `cacheWriteTokens`、`reasoningTokens`；上游报的 `prompt_tokens` 含缓存部分，换算时要减掉，否则输入会被重复计一次。但**免费套餐的这条流里实测没有任何 token 计数字段**（逐帧扫描与整个客户端安装包都没有 `token_usage`，`commerce_credit_config_enable` 恒为 0，只有一份不随生成变化的 `context_window_usage`），所以插件在「上游什么都没报」时按文本密度估算并标 `usageSource: "estimated"`：中文按约 1 字/token、其余按约 4 字符/token，输入取本轮实际发送的提示词、输出取推理与回答文本。它只是显示与上下文压力的参考值，不是计费依据；`estimateUsage: false` 可退回「上游没报就什么都不报」。
- **失败码要能对上游语义。** 适配器把失败先归一成语义（`auth` / `challenge` / `rate-limit` / `risk` / `invalid-param` / `network` / `timeout` / `empty` / `truncated`），再映射到宿主认识的失败码（`AUTH` / `RATE_LIMIT` / `TIMEOUT` / `TRANSPORT` / `EMPTY_RESPONSE` / `MALFORMED_RESPONSE` / `INVALID_REQUEST`），并把这些码放进 `providerRetryPolicy().retryableCodes` 里「确实可重试」的那几个。宿主据此决定重试还是引导登录；不映射的码会落到 `UNKNOWN`，表现是错误文案还在、重试与登录引导全失效。
- **每个上游请求都要带归属头。** 宿主约定每个 provider 的 HTTP 请求带 `user-agent`：豆包客户端 UA 后面追加 `deepseek-harness/<版本> (+仓库地址)`，不覆盖豆包自己的指纹（上游会看它），同时满足归属检查。
- **图片契约方法必须存在。** `imageRequestPricing()` 明确返回「无可定价」（豆包图片是按附件上传的，wire 上没有 image token，本来就没有可按的价）；`imageRequestTarget()` 原样回显图片尺寸（不做重采样）。宿主的计量与图片重采样会**直接调用**这两个方法，缺一个就在别的功能里炸 `adapter.imageRequestPricing is not a function`，而且那处调用不在你的 try/catch 里。
- **线程键优先用 `sessionId`。** 宿主在 `GenerateOptions.sessionId` 里给了会话的稳定 id，续接以它为准；只有在宿主不带这个字段时才退回「首条用户消息的哈希」。按首条消息哈希在「两个会话以同一句话开头」时会串台，`sessionId` 不会。
- **并发按账号串行。** 闸门的名额是「账号」而不是全局：同一个账号同时只跑一条流（上游两条流会互相截断、也更容易限流），不同账号可以并行。默认每账号 1—8 条，排队超时报「豆包正忙」。
- **路由鉴权显式声明。** 设置页路由注册时显式 `auth: 'required'`，访问控制本身交给宿主的 `api-request-trust`（见「隐私」）——插件不再自建 Host/Origin 白名单，那份副本只会误杀绑具体 IP / 走反代 / 配了 `trustedHosts` 的部署。
- **状态写入是原子的。** 每次修改读草稿 → 写同目录临时文件 → `fsync` → 改名替换；临时文件名带随机后缀，按路径串行写入；`dispose()` 先立 `closed` 标记阻断新写入、再等在途写入落盘后才返回，所以卸载时的旧实例不会把整文件写回旧值。读到坏文件改名 `*.corrupt-<时间戳>` 留档再重建。

## 已知边界

- **首启迁移与授权框。** 0.9.0 第一次启动把内联 Cookie 搬进钥匙串（写 → 回读校验 → 删原文件 → 备份 `<state>.pre-keychain.bak`）。同一进程里迁移只会发生一次；遇到 `security` 被系统拦（极少见）会降级文件模式并在 `/diagnostics.credentials.fallbackReason` 里写明原因。迁移助手换机、重建登录钥匙串或 DSH 换了签名身份后，钥匙串项的 ACL 可能失效并弹一次授权框。
- **豆包没有对外开放的 API**，这里用的是客户端自己走的内部协议，会随客户端版本变化而失效。验证于 2026-11。
- **风控**：一旦豆包要求人工验证（`710022004` 这一类），去豆包工作客户端里手动完成一次验证；验证没过之前反复重试只会让限制更久，所以插件把这类失败直接报给你、不自动重试，并把该账号冷却 6 小时。
- **失败也在事件流里**：HTTP 200 之后仍可能收到 `STREAM_ERROR` / `SSE_ERROR` / `STREAM_MSG_ERROR`。插件会把这些事件认成失败、带上游错误码抛出，而不是当成「回答为空」——两者的区别在于你看到的是原因还是沉默。
- **失败信息必须是纯 JSON**：Harness 对每一块流式片段做无损 JSON 校验，一个值为 `undefined` 的字段就会被判成非法片段，报成「Assistant stream chunk must be losslessly JSON-serializable」，把真正的上游原因盖掉。所以失败对象只写有值的字段（错误码、消息，HTTP 状态码有才写），传输层的异常也统一换成插件自己的措辞。
- **app-bound Cookie 解不开**：如果客户端的 Cookie 用 `v20` 前缀（新版 Chromium 的 app-bound 加密），插件会明确报错，此时请在客户端里退出再登录一次（会换回 `v10`），或者改用粘贴 Cookie。
- **签到不能代签**，见上。
- **点数只读不消耗**：插件只查余额，从不用点数发起任何消耗。
- 图片输入需要先把图片传到豆包存储再随请求发送；上传后按账号隔离，不跨账号共享。
- 目录刷新后会丢弃上游已下架的模型：一个已停用的模型继续挂着旧倍率，等于在报一个并不存在的价。
- **全新会话里胶囊要等一次请求**：`modelSelection` 投影的 `lastUsed` 由请求头事件写下，`next` 由你在选择器里点一下写下。所以「这次部署把豆包工作设成默认模型、而且这是个还没发过言的新会话」时，投影两头都是空，胶囊会先藏起来，发完第一句（或点一下选择器）就出现。其余情况（切模型、旧会话）都是即时反应。
- **状态文件损坏会留档重建**：读不出 JSON 时先把坏文件改名成 `*.corrupt-<时间戳>`，再以空状态继续——不这么做的话，下一次 `/credits` 或 `/pill` 的写入会把整份文件（所有账号登录态）覆盖掉。
- **设置页请求有超时**：普通 20 秒，导入与重读积分/点数这类可能弹系统授权框的 120 秒；超时按普通错误报出，可以重试，面板不会卡在「处理中」。

## 隐私

- **凭据留在钥匙串，状态文件只剩元数据。** 0.9.0 起 `lib/credentials.mjs` 接管 Cookie jar 的存放：默认模式 `keychain`（`lib/keychain.mjs` 调 `/usr/bin/security`，service `dsh-connect-dbwork`，account = `accountIdOf()` 算出的 id），`DSH_DOUBAOWORK_CREDENTIAL_STORE=file` 或主机没有 `security` 时退回 `file`（Cookie 存状态文件，也就是旧布局）。状态文件里只有账号 id / 标签 / 设备指纹 / 读数，`normalizeAccount()` 在没有 jar 时不写 `cookies` 键（空对象会被误读成「凭据丢了」）。
- **迁移是「先写、读回校验、再删」。** 首次加载发现状态文件里还有内联 jar 时（`migrateInlineCredentials()`）：逐账号 `writeCredentials()` → `readCredentialsFresh()` 回读 → sessionid 必须一致；任何一步失败就 `useFileStore()` 把整个进程降级为文件模式并原样保留文件，所以被拒的钥匙串永远不会吃掉账号。全部成功后才写元数据版状态文件，并把旧文件备份成 `<state>.pre-keychain.bak`。
- **写入的已知代价。** 零依赖只能走 `security` CLI，凭据作为 `-w` 参数传给子进程，会在毫秒级窗口里出现在进程参数中；同时项的 ACL 信任这个共享 CLI，同用户下知道 service 名的进程可读。换来的是静态加密：钥匙串库由登录密码加密，备份 / 同步 / 拷走的 `~/.dsh` 都没有可用 Cookie。要「只有本插件能读」必须引入原生钥匙串绑定，那会破坏零依赖，且 DSH 换签名后又变成弹授权框。
- **诊断可见。** `/diagnostics.credentials` = `{ store, cached, fallbackReason, accounts, missing, errors }`：`store` 是 `keychain` 或 `file`，`missing` 是读不回 jar、需要重新导入的账号 id。
- 插件不收集遥测，不访问豆包之外的域名（图片上传会用到豆包返回的 ImageX / 存储域名，且只带短期上传凭证，不带 Cookie）。
- 设置页接口的访问控制交给宿主：路由注册后由宿主的 `api-request-trust` 在凭据校验前拦（`Host` 必须是回环、绑定 IP 或 `trustedHosts`，`Origin` 必须同源，拒绝 cross-site）。插件不再自建更严的 Host/Origin 白名单——那份副本只认字面回环值，绑具体 IP、反代、配了 `trustedHosts` 的部署会被它误杀成 403。

## 发布物检查

- `scripts/check-package.mjs` 是发布前唯一的守门人：先取 `npm pack --dry-run --json` 的真实清单（取不到就按 `files` 白名单展开），再检查 ① 清单里不得有 `*.cn.json` / `live-state.json` / `*.bak` / `*.corrupt-*` / `*.log` / `*.tmp` / `node_modules` / `.git` / 系统垃圾文件；② 每个文本文件不得命中 `sessionid=`/`"sessionid": "…"` 这类真实 Cookie 特征（命中只报 `file:line`，绝不把疑似值打印出来）；③ `main`、`icon`、`exports`、`dsh.bundle.patch` 引用的路径必须存在且被 `files` 覆盖；④ name / displayName / version / description / LICENSE 一致性。
- 触发点：`pnpm run check:package`、`prepublishOnly`，以及 `pnpm publish` 本身。`private: true` 让 `npm publish` 直接失败，是「不误发」的第一道锁；检查脚本是第二道。

## 许可

MIT。与豆包 / 字节跳动无关，非官方插件。
