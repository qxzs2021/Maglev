#!/usr/bin/env node
/** Build the shipped zh-CN dictionary from Argos output and reviewed UI copy. */
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const raw = require(path.join(root, 'i18n/zh-raw.json'));
const extracted = require(path.join(root, 'i18n/extracted.json'));
const overrides = {
  'Unexpected response':'响应异常','Assistant':'助手','Transfers':'传输','Feeds':'订阅','Share':'分享',
  'Sign in':'登录','Sign out':'退出登录','Today':'今天','Yesterday':'昨天','Loading…':'加载中…','Loading':'加载中',
  'Later':'稍后','Back':'返回','Go back':'返回','More':'更多','Dismiss':'忽略','Stats':'统计','Accent':'强调色',
  'English':'英语','Light':'浅色','Dim':'暗色','Clean':'简洁','Mono':'等宽','Retro':'复古','Trial':'试用',
  'All time':'全部时间','Always':'始终','Block':'屏蔽','Blocked':'已屏蔽','Blocker':'拦截器','Pop-ups':'弹窗',
  'Cookies':'Cookie','Private browsing':'无痕浏览','Reload':'重新加载','See all':'查看全部','Select none':'全不选',
  'Lyrics':'歌词','New':'新建','Number':'数量',"Today's allowance":'今日额度','Took too long':'耗时过长',
  'This is a live stream':'这是直播流','Biggest':'最大','Biggest first':'从大到小','Biggest share':'最大分享量',
  '1 year':'1 年','Android':'Android','Atom':'Atom','Google Play':'Google Play','F-Droid':'F-Droid',
  'Departure board':'出发信息板','Cargo':'流量','Added to Transfers.':'已添加到传输。','In Transfers':'在传输中',
  "It's in Transfers.":'它在传输中。','No sources are on':'未开启任何来源','No source answered':'没有来源响应',
  'Address suggestions':'地址建议','No matches':'无匹配项','No feeds yet':'还没有订阅','Feeds is turned off':'订阅已关闭',
  'History is off':'历史记录已关闭','Clear finished…':'清除已完成…','Filter files':'筛选文件',
  'Not added: storage full':'未添加：存储空间已满','Not added: you stopped':'未添加：你已停止',
  'No peers connected':'没有已连接的节点','No video here':'这里没有视频','No video in this post':'这条帖子没有视频',
  'Nothing blocked yet':'尚未拦截任何内容','Nothing new yet':'暂无新内容','Not enough space':'空间不足',
  'Folder access lost':'文件夹访问权限已丢失','Kept free for your phone':'为手机保留的可用空间','Low space':'空间不足',
  'Free up space':'释放空间','New folder':'新建文件夹','Storage access denied':'存储访问被拒绝',
  'Magnet link':'磁力链接','magnet link':'磁力链接','Add this magnet link':'添加此磁力链接',
  'Magnet link copied.':'磁力链接已复制。','Encrypt peer connections':'加密节点连接','Through debrid':'通过 Debrid',
  'Boost mode':'加速模式','Battery saver is on.':'省电模式已开启。',
  'Data Saver is on for Maglev.':'Maglev 的数据节省模式已开启。','Move down':'向下移动','Move up':'向上移动',
  'Descending':'降序','Ascending':'升序','Open in new tab':'在新标签页打开','New tab':'新建标签页',
  'Tabs':'标签页','Close tab':'关闭标签页','Close all tabs':'关闭所有标签页',
  'Open image in new tab':'在新标签页打开图片','OpenSubtitles':'OpenSubtitles',
  'Use OpenSubtitles':'使用 OpenSubtitles',"Couldn't reach OpenSubtitles":'无法连接 OpenSubtitles',
  'Sign in again':'重新登录','Watch':'观看','Watch this search':'监视此搜索','Testing':'测试',
  'This site took too long':'此站点响应超时','The site took too long':'站点响应超时',
  'The site sent you to an address that does not exist.':'站点将你重定向到不存在的地址。',
  'Maglev stopped this link':'Maglev 已停止此链接','Maglev stopped this site':'Maglev 已停止此站点',
};
const brand = /\b(?:Maglev|OpenSubtitles|F-Droid|Google Play|YouTube|GitHub|Reddit|Wi-Fi|Debrid|TorBox|Real-Debrid|AllDebrid|Offcloud|OpenRouter|SearXNG|Kagi|LRCLIB|JioSaavn|SoundCloud|Spotify|VLC|Chrome|Firefox|Android|MP3|Opus|M4A|APK|PDF|RAR|JSON|API|VPN|UPI|PIN|kbps|MB\/s|GB|TB)\b/g;
function polish(s) {
  let value = String(s ?? '').replace(brand, '$&').replace(/\s+([，。！？；：、])/g, '$1')
    .replace(/([，。！？；：、])\s+/g, '$1').replace(/\s{2,}/g, ' ').trim();
  for (const [en, zh] of Object.entries(overrides)) value = value.replaceAll(en, zh);
  return value;
}
const strings = {};
for (const { en } of extracted.strings) {
  const value = overrides[en] ?? raw.strings[en] ?? en;
  strings[en] = overrides[en] ? value : polish(value);
}
const templates = extracted.templates.map(({ tpl }) => ({ source: tpl, target: raw.templates[tpl] ?? tpl.replace(/\u0000(\d+)\u0000/g, 'X$1') }));
const skipped = {
  '\u00000\u0000 percent':'X0%',
  '\u00000\u0000 sent · \u00001\u0000 received':'已发送 X0 · 已接收 X1',
  'Only download at night (\u00000\u0000–\u00001\u0000)':'仅在夜间下载（X0–X1）',
  '\u00000\u0000 picked. Room for \u00001\u0000.\u00002\u0000':'已选择 X0 项，可用空间 X1。X2',
  'Today · \u00000\u0000':'今天 · X0','Yesterday · \u00000\u0000':'昨天 · X0',
};
for (const [source, target] of Object.entries(skipped)) {
  const found = templates.find(t => t.source === source);
  if (found) found.target = target; else templates.push({ source, target });
}
for (const t of templates) {
  const expected = [...t.source.matchAll(/\\u0000(\\d+)\\u0000/g)].map(m => `X${m[1]}`).sort();
  t.target = polish(t.target);
  // Override English fragments only in literal portions, never in placeholder values.
  for (const [en, zh] of Object.entries(overrides)) {
    const parts = t.target.split(/(X\\d+)/g);
    t.target = parts.map((part, i) => i % 2 === 0 ? part.replaceAll(en, zh) : part).join('');
  }
}
fs.writeFileSync(path.join(root, 'i18n/zh-CN.json'), JSON.stringify({ strings, templates }, null, 2) + '\n');
const missing = extracted.strings.filter(({ en }) => !strings[en]);
if (missing.length) throw new Error(`Missing translations: ${missing.length}`);
for (const t of templates) {
  const src = [...t.source.matchAll(/\u0000(\d+)\u0000/g)].map(m => `X${m[1]}`).sort();
  const dst = [...t.target.matchAll(/X\d+/g)].map(m => m[0]).sort();
  if (JSON.stringify(src) !== JSON.stringify(dst)) throw new Error(`Placeholder mismatch: ${t.source} => ${t.target}`);
}
console.log(`Built zh-CN: ${Object.keys(strings).length} strings, ${templates.length} templates.`);
