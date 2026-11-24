package github

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestFetchCalendarReadsDatesLevelsAndCounts(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Accept-Language") != "en-US" || r.Header.Get("Authorization") != "" {
			t.Error("calendar requests must ask for English public markup")
		}
		fmt.Fprint(w, `<table>
<tr><td id="later" data-date="2026-10-03" data-level="4"></td></tr>
<tr><td id="earlier" data-date="2026-10-02" data-level="0"></td></tr>
</table>
<tool-tip for="later"><strong>1,234</strong> contributions on October 3rd.</tool-tip>
<tool-tip for="earlier">No contributions on October 2nd.</tool-tip>`)
	}))
	defer server.Close()
	calendar, err := fetchCalendar(server.Client(), server.URL)
	if err != nil {
		t.Fatal(err)
	}
	if calendar.Total != 1234 || len(calendar.Days) != 2 {
		t.Fatalf("unexpected calendar: %+v", calendar)
	}
	if calendar.Days[0].Date.Day() != 2 || calendar.Days[0].Count != 0 ||
		calendar.Days[1].Date.Day() != 3 || calendar.Days[1].Level != 4 || calendar.Days[1].Count != 1234 {
		t.Fatalf("unexpected days: %+v", calendar.Days)
	}
}

func TestParseCalendarRejectsMissingCounts(t *testing.T) {
	_, err := parseCalendar(strings.NewReader(`<table><tr><td id="missing" data-date="2026-10-02" data-level="2"></td></tr></table>`))
	if err == nil {
		t.Fatal("a contribution cell without its count must not be presented as zero")
	}
}
