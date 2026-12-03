package i18n

import (
	"encoding/json"
	"maps"
	"strings"
)

type Catalog struct {
	entries map[string]map[string]string
}

var defaults = Catalog{entries: dictionary}

// WithPrivacySections applies public, language-specific overrides to the
// privacy notices. The same catalog renders the page and updates its UI.
func WithPrivacySections(sections map[string]map[string]string) Catalog {
	if len(sections) == 0 {
		return defaults
	}

	merged := make(map[string]map[string]string, len(dictionary))
	for lang, entries := range dictionary {
		localized := maps.Clone(entries)
		for _, section := range [...]string{"preferences", "stats", "account", "likes", "comments", "hosting"} {
			if text := strings.TrimSpace(sections[section][lang]); text != "" {
				localized["privacy."+section] = text
			}
		}
		merged[lang] = localized
	}
	return Catalog{entries: merged}
}

func (c Catalog) JSON() string {
	data, _ := json.Marshal(c.entries)
	return string(data)
}

var dictionary = map[string]map[string]string{
	"zh_CN": {
		"memos.comments":          "评论",
		"memos.comments_disabled": "评论已关闭",
		"memos.views":             "浏览量",

		"account.login":     "使用 GitHub 登录",
		"account.logout":    "退出登录",
		"likes.like":        "喜欢",
		"likes.unlike":      "取消喜欢",
		"likes.unavailable": "喜欢暂时不可用，点击重试",
		"likes.failed":      "未能更新喜欢，请重试。",
		"rss.subscribe":     "订阅本站更新（RSS）",
		"rss.description":   "在 RSS 阅读器中添加此地址，订阅本站新发布的笔记与随记。",
		"rss.address":       "RSS 订阅地址",
		"rss.open":          "打开订阅源",
		"rss.copy":          "复制地址",
		"rss.copy_fallback": "复制失败，地址已选中，请手动复制。",

		"privacy.link":        "隐私",
		"privacy.title":       "隐私政策",
		"privacy.preferences": "主题、界面语言和阅读偏好保存在当前浏览器。",
		"privacy.stats":       "本站累计页面浏览量，并按当前连接数显示在线人数。这两项统计均无需 Cookie。",
		"privacy.account":     "使用 GitHub 登录时，当前浏览器会保存 giscus 登录会话。",
		"privacy.likes":       "本站按 GitHub 账号记录点赞。",
		"privacy.comments":    "评论公开发布在 GitHub Discussions。",
		"privacy.hosting":     "托管服务处理访问请求时可能记录 IP 地址等连接信息。",

		"nav.memos":                "随记",
		"memos.filters":            "日历与标签",
		"memos.calendar":           "随记日历",
		"memos.previous_month":     "上个月",
		"memos.next_month":         "下个月",
		"memos.all_dates":          "全部日期",
		"memos.reset":              "清除筛选",
		"memos.empty":              "还没有发布的随记。",
		"memos.open":               "阅读随记与评论",
		"memos.pinned":             "已置顶",
		"memos.updated":            "更新于",
		"memos.detail":             "随记",
		"seo.memos.description":    "记录当下的想法、见闻与生活片段。",
		"nav.primary":              "主导航",
		"nav.home":                 "首页",
		"nav.notes":                "笔记",
		"nav.archive":              "归档",
		"nav.calendar":             "日历",
		"calendar.all_posts":       "全部文章",
		"calendar.choose_month":    "切换月份",
		"calendar.previous_year":   "上一年",
		"calendar.next_year":       "下一年",
		"calendar.today":           "今天",
		"calendar.filters":         "筛选日历标签",
		"calendar.empty_day":       "当天没有符合筛选条件的文章。",
		"calendar.javascript":      "启用 JavaScript 后即可浏览日历。",
		"seo.calendar.description": "按发布日期和标签浏览 Daybook 的文章。",
		"nav.graph":                "图谱",
		"nav.about":                "关于",
		"action.search":            "搜索",
		"action.tags":              "标签",
		"action.attachments":       "附件",
		"action.back":              "返回",
		"action.top":               "回到顶部",
		"action.bottom":            "直达底部",
		"action.theme":             "切换主题",
		"action.palette":           "切换暖色配色",
		"action.rss":               "RSS订阅",
		"action.reader":            "阅读模式",
		"action.exit_reader":       "退出阅读模式",
		"tooltip.search":           "搜索",
		"tooltip.tags":             "标签",
		"tooltip.theme":            "切换主题",
		"tooltip.palette":          "切换暖色配色",
		"tooltip.attachments":      "附件",
		"tooltip.back":             "返回",
		"post.bilingual":           "中/EN",
		"post.translation":         "阅读另一语言版本",
		"post.toc":                 "目录",
		"post.progress":            "阅读进度",
		"post.min_read":            "min",
		"post.words":               "chars",
		"search.placeholder":       "搜索笔记和随记…",
		"search.empty":             "没有找到相关内容",
		"search.loading":           "正在加载搜索索引…",
		"search.index_unavailable": "搜索索引加载失败，请重试。",
		"action.close":             "关闭",
		"home.hero_label":          "简介",
		"archive.title":            "归档",
		"archive.days":             "天",
		"archive.posts":            "篇文章",
		"archive.words.k":          "千字",
		"archive.empty":            "还没有发布的文章。",
		"graph.title":              "图谱",
		"graph.search":             "搜索文章标题...",
		"graph.orphans":            "孤立节点",
		"graph.reset":              "重置",
		"about.title":              "关于",
		"tag.empty":                "暂无标签",
		"footer.views":             "访问",
		"footer.words":             "字数",
		"footer.uptime":            "历时",
		"seo.tag.description":      "浏览 Daybook 中与「{Tag}」相关的文章、笔记与技术记录。",
		"seo.notes.description":    "按时间线浏览 Daybook 的全部文章、笔记与技术记录。",
		"seo.archive.description":  "按时间线浏览 Daybook 的全部文章、笔记与技术记录。",
		"seo.graph.description":    "探索 Daybook 中的知识关联网络。",
		"theme.light":              "浅色",
		"theme.dark":               "深色",
		"theme.system":             "跟随系统",
		"theme.system_light":       "跟随系统（浅色）",
		"theme.system_dark":        "跟随系统（深色）",
		"palette.cool":             "冷色",
		"palette.warm":             "暖色",
		"palette.warm_theme":       "暖色主题",
		"action.share":             "分享",
		"action.close_share":       "关闭分享",
		"action.copy":              "复制",
		"action.copied":            "已复制",
	},
	"en_US": {
		"memos.comments":          "Comments",
		"memos.comments_disabled": "Comments are disabled",
		"memos.views":             "Views",

		"account.login":     "Sign in with GitHub",
		"account.logout":    "Sign out",
		"likes.like":        "Like",
		"likes.unlike":      "Unlike",
		"likes.unavailable": "Likes unavailable. Click to retry.",
		"likes.failed":      "Could not update your like. Please retry.",
		"rss.subscribe":     "Subscribe to this site (RSS)",
		"rss.description":   "Add this address to your RSS reader to follow new notes and memos from this site.",
		"rss.address":       "RSS feed address",
		"rss.open":          "Open feed",
		"rss.copy":          "Copy address",
		"rss.copy_fallback": "Copy failed. The address is selected; please copy it manually.",

		"privacy.link":        "Privacy",
		"privacy.title":       "Privacy policy",
		"privacy.preferences": "Your browser stores your theme, language, and reading preferences.",
		"privacy.stats":       "Views are counted per page. Online counts reflect open connections. Both work without cookies.",
		"privacy.account":     "After GitHub sign-in, your browser stores your giscus session.",
		"privacy.likes":       "The site links likes to your GitHub account.",
		"privacy.comments":    "Comments are public on GitHub Discussions.",
		"privacy.hosting":     "The hosting provider may log connection details such as IP addresses.",

		"nav.memos":                "Memos",
		"memos.filters":            "Calendar and tags",
		"memos.calendar":           "Memo calendar",
		"memos.previous_month":     "Previous month",
		"memos.next_month":         "Next month",
		"memos.all_dates":          "All dates",
		"memos.reset":              "Clear filters",
		"memos.empty":              "No memos yet.",
		"memos.open":               "Read memo and comments",
		"memos.pinned":             "Pinned",
		"memos.updated":            "Updated",
		"memos.detail":             "Memo",
		"seo.memos.description":    "Thoughts, observations, and everyday moments.",
		"nav.primary":              "Main navigation",
		"nav.home":                 "Home",
		"nav.notes":                "Notes",
		"nav.archive":              "Archive",
		"nav.calendar":             "Calendar",
		"calendar.all_posts":       "All articles",
		"calendar.choose_month":    "Choose a month",
		"calendar.previous_year":   "Previous year",
		"calendar.next_year":       "Next year",
		"calendar.today":           "Today",
		"calendar.filters":         "Filter calendar by tag",
		"calendar.empty_day":       "No matching articles on this day.",
		"calendar.javascript":      "Enable JavaScript to browse the calendar.",
		"seo.calendar.description": "Browse Daybook articles by publication date and tag.",
		"nav.graph":                "Graph",
		"nav.about":                "About",
		"action.search":            "Search",
		"action.tags":              "Tags",
		"action.attachments":       "Attachments",
		"action.back":              "Back",
		"action.top":               "Top",
		"action.bottom":            "Bottom",
		"action.theme":             "Theme",
		"action.palette":           "Warm palette",
		"action.rss":               "RSS",
		"action.reader":            "Reader mode",
		"action.exit_reader":       "Exit reader mode",
		"tooltip.search":           "Search",
		"tooltip.tags":             "Tags",
		"tooltip.theme":            "Toggle Theme",
		"tooltip.palette":          "Toggle warm palette",
		"tooltip.attachments":      "Attachments",
		"tooltip.back":             "Back",
		"post.bilingual":           "Bilingual",
		"post.translation":         "Read the other language version",
		"post.toc":                 "Table of Contents",
		"post.progress":            "Reading progress",
		"post.min_read":            "min",
		"post.words":               "words",
		"search.placeholder":       "Search notes and memos…",
		"search.empty":             "No results found",
		"search.loading":           "Loading search index…",
		"search.index_unavailable": "Could not load the search index. Try again.",
		"action.close":             "Close",
		"home.hero_label":          "Introduction",
		"archive.title":            "Archive",
		"archive.days":             "days",
		"archive.posts":            "posts",
		"archive.words.k":          "k words",
		"archive.empty":            "No posts found.",
		"graph.title":              "Graph",
		"graph.search":             "Search titles...",
		"graph.orphans":            "Orphans",
		"graph.reset":              "Reset",
		"about.title":              "About",
		"tag.empty":                "No tags",
		"footer.views":             "Views",
		"footer.words":             "Words",
		"footer.uptime":            "Uptime",
		"seo.tag.description":      "Browse articles, notes, and technical records related to '{Tag}' in Daybook.",
		"seo.notes.description":    "Browse all articles, notes, and technical records in Daybook by timeline.",
		"seo.archive.description":  "Browse all articles, notes, and technical records in Daybook by timeline.",
		"seo.graph.description":    "Explore the knowledge association network in Daybook.",
		"theme.light":              "Light",
		"theme.dark":               "Dark",
		"theme.system":             "System",
		"theme.system_light":       "System (Light)",
		"theme.system_dark":        "System (Dark)",
		"palette.cool":             "Cool",
		"palette.warm":             "Warm",
		"palette.warm_theme":       "Warm theme",
		"action.share":             "Share",
		"action.close_share":       "Close share",
		"action.copy":              "Copy",
		"action.copied":            "Copied",
	},
}

func T(lang, key string) string {
	return defaults.T(lang, key)
}

func (c Catalog) T(lang, key string) string {
	if text, ok := c.entries[lang][key]; ok {
		return text
	}
	if text, ok := c.entries["zh_CN"][key]; ok {
		return text
	}
	return key
}
