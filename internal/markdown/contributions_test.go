package markdown

import (
	"strings"
	"testing"
	"time"

	"github.com/StatIndet/daybook/internal/github"
)

func TestContributionDirectiveRendersOnlyMarkdownBlocks(t *testing.T) {
	directive := `::github-contributions{user="Example"}`
	source := "Before\n" + directive + "\nAfter\n\n" +
		"```text\n" + directive + "\n```\n\n" +
		"    " + directive + "\n\n" +
		"<!--\n" + directive + "\n-->\n\n" +
		"%%\n" + directive + "\n%%\n\n" +
		`::github-contributions{user="../../example"}`
	var requests []string
	doc, err := ToHTMLWithOptions(source, Options{
		Lang: "en_US",
		Contributions: func(login string) *github.Calendar {
			requests = append(requests, login)
			return &github.Calendar{Total: 5, Days: []github.Day{
				{Date: time.Date(2026, 10, 1, 0, 0, 0, 0, time.UTC), Count: 5, Level: 2},
			}}
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(requests) != 1 || requests[0] != "Example" {
		t.Fatalf("unexpected calendar requests: %v", requests)
	}
	for _, want := range []string{`<p>Before</p>`, `<p>After</p>`, `<figure class="github-contributions"><figcaption data-calendar-summary>5 contributions in the last year</figcaption>`, `<div class="github-calendar-footer"><a href="https://github.com/Example">@Example</a>`, `data-level="2" title="2026-10-01: 5"`} {
		if !strings.Contains(doc.HTML, want) {
			t.Errorf("expected %q in %s", want, doc.HTML)
		}
	}
}

func TestContributionDirectiveKeepsProfileLinkOnFailure(t *testing.T) {
	html, err := ToHTML(`::github-contributions{user="Example"}`)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(html, `href="https://github.com/Example"`) || !strings.Contains(html, "贡献数据暂不可用") || strings.Contains(html, "github-calendar-day") {
		t.Fatalf("unexpected fallback: %s", html)
	}
}

func TestLiveContributionDirectiveAllowsRefreshAfterBuildFailure(t *testing.T) {
	html, err := ToHTML(`::github-contributions{user="Example" live="true"}`)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`data-calendar-user="Example"`, `class="github-calendar"`, `tabindex="0" hidden`} {
		if !strings.Contains(html, want) {
			t.Fatalf("missing %q in %s", want, html)
		}
	}
}
