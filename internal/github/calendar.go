package github

import (
	"fmt"
	"io"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"golang.org/x/net/html"
)

type Calendar struct {
	Days      []Day
	Total     int
	FetchedAt time.Time
}

type Day struct {
	Date  time.Time
	Count int
	Level int
}

var loginPattern = regexp.MustCompile(`^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$`)
var countPattern = regexp.MustCompile(`^([0-9][0-9,]*) contributions? on `)

func ValidLogin(login string) bool {
	return loginPattern.MatchString(login)
}

// NewCalendarLookup shares each public calendar request across a site build.
func NewCalendarLookup(warnf func(string, ...any)) func(string) *Calendar {
	client := &http.Client{Timeout: 5 * time.Second}
	calendars := make(map[string]*Calendar)
	return func(login string) *Calendar {
		if !ValidLogin(login) {
			return nil
		}
		login = strings.ToLower(login)
		if calendar, ok := calendars[login]; ok {
			return calendar
		}
		calendar, err := fetchCalendar(client, "https://github.com/users/"+login+"/contributions")
		if err != nil && warnf != nil {
			warnf("GitHub contribution calendar for %s: %v", login, err)
		}
		calendars[login] = calendar
		return calendar
	}
}

func fetchCalendar(client *http.Client, url string) (*Calendar, error) {
	request, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("Accept-Language", "en-US")
	response, err := client.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d", response.StatusCode)
	}
	const limit = 1 << 20
	source := &io.LimitedReader{R: response.Body, N: limit + 1}
	calendar, err := parseCalendar(source)
	if source.N == 0 {
		return nil, fmt.Errorf("calendar response exceeds %d bytes", limit)
	}
	if err != nil {
		return nil, err
	}
	calendar.FetchedAt = time.Now().UTC()
	return calendar, nil
}

// The public calendar provides the date and intensity on each cell and the
// daily count in its associated tooltip. Only those values leave this parser.
func parseCalendar(source io.Reader) (*Calendar, error) {
	root, err := html.Parse(source)
	if err != nil {
		return nil, err
	}
	cells := make(map[string]Day)
	tooltips := make(map[string]string)
	for node := range root.Descendants() {
		if node.Type != html.ElementNode {
			continue
		}
		switch node.Data {
		case "td":
			date := attr(node, "data-date")
			id := attr(node, "id")
			if date == "" || id == "" {
				continue
			}
			day, dateErr := time.Parse(time.DateOnly, date)
			level, levelErr := strconv.Atoi(attr(node, "data-level"))
			if dateErr != nil || levelErr != nil || level < 0 || level > 4 {
				return nil, fmt.Errorf("invalid calendar cell for %q", date)
			}
			cells[id] = Day{Date: day, Level: level}
		case "tool-tip":
			if target := attr(node, "for"); target != "" {
				var label strings.Builder
				for child := range node.Descendants() {
					if child.Type == html.TextNode {
						label.WriteString(child.Data)
					}
				}
				tooltips[target] = strings.TrimSpace(label.String())
			}
		}
	}
	if len(cells) == 0 || len(cells) > 54*7 {
		return nil, fmt.Errorf("unexpected number of calendar cells: %d", len(cells))
	}
	calendar := &Calendar{Days: make([]Day, 0, len(cells))}
	for id, day := range cells {
		if day.Level > 0 {
			match := countPattern.FindStringSubmatch(tooltips[id])
			if len(match) == 0 {
				return nil, fmt.Errorf("missing contribution count for %s", day.Date.Format(time.DateOnly))
			}
			day.Count, err = strconv.Atoi(strings.ReplaceAll(match[1], ",", ""))
			if err != nil {
				return nil, err
			}
		}
		calendar.Total += day.Count
		calendar.Days = append(calendar.Days, day)
	}
	slices.SortFunc(calendar.Days, func(a, b Day) int { return a.Date.Compare(b.Date) })
	for i := 1; i < len(calendar.Days); i++ {
		if calendar.Days[i].Date.Sub(calendar.Days[i-1].Date) != 24*time.Hour {
			return nil, fmt.Errorf("calendar dates are not consecutive")
		}
	}
	return calendar, nil
}

func attr(node *html.Node, key string) string {
	for _, attribute := range node.Attr {
		if attribute.Key == key {
			return attribute.Val
		}
	}
	return ""
}
