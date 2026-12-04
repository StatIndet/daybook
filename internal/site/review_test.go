package site

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/StatIndet/daybook/internal/content"
	"github.com/StatIndet/daybook/internal/search"
)

func TestBuildReviewIndicatorsFromTags(t *testing.T) {
	audio := httptest.NewServer(http.NotFoundHandler())
	t.Cleanup(audio.Close)
	vault := t.TempDir()
	publicDir := filepath.Join(t.TempDir(), "public")
	writeTestFile(t, vault, "pages/about.md", "---\ntitle: About\n---\nAbout.")
	writeTestFile(t, vault, "notes/chinese.md", "---\ndate: 2026-12-04\ntags: [乐评, music-review, 书评, 游戏, 影评]\n---\nChinese tags.")
	writeTestFile(t, vault, "notes/english.md", "---\ndate: 2026-12-04\nlang: en_US\ntags: [music-review, book-review, game, screen-review]\n---\nEnglish tags.")
	writeTestFile(t, vault, "notes/player.md", "---\ndate: 2026-12-04\ntags: [music review, game-design, 书评/小说, 影评推荐]\n---\n::music{url=\""+audio.URL+"/track.flac\" title=\"Embedded Track\"}")

	if _, err := Build(Options{ContentDir: vault, NotesDir: filepath.Join(vault, "notes"), PublicDir: publicDir}); err != nil {
		t.Fatal(err)
	}

	want := map[string][]content.ReviewIndicator{
		"/notes/chinese/": {
			{TransitionName: "review-music", Icon: "music_note_2", Label: "乐评"},
			{TransitionName: "review-book", Icon: "menu_book", Label: "书评"},
			{TransitionName: "review-game", Icon: "sports_esports", Label: "游戏"},
			{TransitionName: "review-screen", Icon: "movie", Label: "影评"},
		},
		"/en_US/notes/english/": {
			{TransitionName: "review-music", Icon: "music_note_2", Label: "music-review"},
			{TransitionName: "review-book", Icon: "menu_book", Label: "book-review"},
			{TransitionName: "review-game", Icon: "sports_esports", Label: "game"},
			{TransitionName: "review-screen", Icon: "movie", Label: "screen-review"},
		},
		"/notes/player/": nil,
	}
	for url, indicators := range want {
		html := readPublicAsset(t, publicDir, url+"index.html")
		if strings.Count(html, `class="material-symbol notes-item-review"`) != len(indicators) || strings.Contains(html, `data-article-shared="music"`) {
			t.Errorf("%s: expected exactly %d manual review indicators", url, len(indicators))
		}
		for _, indicator := range indicators {
			markup := `data-article-shared="` + indicator.TransitionName + `">` + indicator.Icon + `</span>`
			if !strings.Contains(html, markup) {
				t.Errorf("%s: missing %s icon", url, indicator.TransitionName)
			}
		}
		if url == "/notes/player/" && !strings.Contains(html, `class="music-custom-player"`) {
			t.Error("embedded music player was not rendered")
		}
	}
	for _, url := range []string{"/notes/", "/en_US/notes/"} {
		html := readPublicAsset(t, publicDir, url+"index.html")
		for _, indicator := range want["/notes/chinese/"] {
			if count := strings.Count(html, `data-article-shared="`+indicator.TransitionName+`"`); count != 2 {
				t.Errorf("%s: found %d %s icons, want one per matching note", url, count, indicator.TransitionName)
			}
		}
		if strings.Contains(html, `data-article-shared="music"`) {
			t.Errorf("%s: found an automatic music indicator", url)
		}
	}

	indexJSON := readPublicAsset(t, publicDir, "/search.json")
	if strings.Contains(indexJSON, `"hasMusic":`) {
		t.Error("search still exports the automatic music field")
	}
	var index []search.IndexItem
	if err := json.Unmarshal([]byte(indexJSON), &index); err != nil {
		t.Fatal(err)
	}
	got := make(map[string][]content.ReviewIndicator)
	for _, item := range index {
		for _, version := range item.Versions {
			got[version.URL] = version.ReviewIndicators
		}
	}
	for url, indicators := range want {
		if found, ok := got[url]; !ok || !slices.Equal(found, indicators) {
			t.Errorf("%s: search indicators = %v, want %v", url, found, indicators)
		}
	}
}
