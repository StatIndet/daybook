package markdown

import (
	"fmt"
	"strings"
	"time"

	"github.com/StatIndet/daybook/internal/github"
	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/parser"
	"github.com/yuin/goldmark/renderer"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"
)

var kindContributions = ast.NewNodeKind("GitHubContributions")

type contributionsBlock struct {
	ast.BaseBlock
	login string
	live  bool
}

func (b *contributionsBlock) Kind() ast.NodeKind { return kindContributions }
func (b *contributionsBlock) Dump(source []byte, level int) {
	ast.DumpHelper(b, source, level, map[string]string{"User": b.login}, nil)
}

type contributionsParser struct{}

func (contributionsParser) Trigger() []byte { return []byte{':'} }
func (contributionsParser) Open(_ ast.Node, reader text.Reader, _ parser.Context) (ast.Node, parser.State) {
	line, _ := reader.PeekLine()
	name, attrs, ok := parseLeafDirective(string(line))
	if !ok || name != "github-contributions" || !github.ValidLogin(attrs["user"]) {
		return nil, parser.NoChildren
	}
	reader.AdvanceToEOL()
	return &contributionsBlock{login: attrs["user"], live: attrs["live"] == "true"}, parser.NoChildren
}
func (contributionsParser) Continue(ast.Node, text.Reader, parser.Context) parser.State {
	return parser.Close
}
func (contributionsParser) Close(ast.Node, text.Reader, parser.Context) {}
func (contributionsParser) CanInterruptParagraph() bool                 { return true }
func (contributionsParser) CanAcceptIndentedLine() bool                 { return false }

type contributionsExtension struct {
	options Options
}

func (e contributionsExtension) Extend(md goldmark.Markdown) {
	md.Parser().AddOptions(parser.WithBlockParsers(util.Prioritized(contributionsParser{}, 500)))
	md.Renderer().AddOptions(renderer.WithNodeRenderers(util.Prioritized(e, 500)))
}

func (e contributionsExtension) RegisterFuncs(reg renderer.NodeRendererFuncRegisterer) {
	reg.Register(kindContributions, func(w util.BufWriter, _ []byte, node ast.Node, entering bool) (ast.WalkStatus, error) {
		if entering {
			w.WriteString(renderGitHubContributions(node.(*contributionsBlock), e.options))
			w.WriteByte('\n')
		}
		return ast.WalkContinue, nil
	})
}

func renderGitHubContributions(block *contributionsBlock, options Options) string {
	var calendar *github.Calendar
	if options.Contributions != nil {
		calendar = options.Contributions(block.login)
	}

	lang := "zh-CN"
	label, less, more := "GitHub 贡献日历", "少", "多"
	total := "%d 次贡献（过去一年）"
	unavailable := "贡献数据暂不可用"
	if options.Lang == "en_US" {
		lang = "en-US"
		label, less, more = "GitHub contribution calendar", "Less", "More"
		total = "%d contributions in the last year"
		unavailable = "Contribution data is temporarily unavailable"
	}
	var panel strings.Builder
	panel.WriteString(`<figure class="github-contributions"`)
	if block.live {
		fmt.Fprintf(&panel, ` data-calendar-user="%s" lang="%s"`, block.login, lang)
		if calendar != nil && !calendar.FetchedAt.IsZero() {
			fmt.Fprintf(&panel, ` data-calendar-updated="%s"`, calendar.FetchedAt.Format(time.RFC3339Nano))
		}
	}
	fmt.Fprintf(&panel, `><figcaption><a href="https://github.com/%s">GitHub @%s</a>`, block.login, block.login)
	hasDays := calendar != nil && len(calendar.Days) > 0
	summary := unavailable
	if hasDays {
		summary = fmt.Sprintf(total, calendar.Total)
	}
	fmt.Fprintf(&panel, `<span data-calendar-summary>%s</span></figcaption>`, summary)
	if !hasDays && !block.live {
		panel.WriteString("</figure>")
		return panel.String()
	}
	visibility := ""
	if !hasDays {
		visibility = " hidden"
	}
	fmt.Fprintf(&panel, `<div class="github-calendar-scroll" role="region" aria-label="%s" tabindex="0"%s><div class="github-calendar" role="img" aria-label="%s">`, label, visibility, summary)
	if hasDays {
		for range int(calendar.Days[0].Date.Weekday()) {
			panel.WriteString(`<span aria-hidden="true"></span>`)
		}
		for _, day := range calendar.Days {
			fmt.Fprintf(&panel, `<span class="github-calendar-day" data-level="%d" title="%s: %d"></span>`, day.Level, day.Date.Format(time.DateOnly), day.Count)
		}
	}
	fmt.Fprintf(&panel, `</div></div><div class="github-calendar-key" aria-hidden="true"%s><span>%s</span>`, visibility, less)
	for level := range 5 {
		fmt.Fprintf(&panel, `<i data-level="%d"></i>`, level)
	}
	fmt.Fprintf(&panel, "<span>%s</span></div></figure>", more)
	return panel.String()
}
