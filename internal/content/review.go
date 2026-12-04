package content

import "strings"

type ReviewIndicator struct {
	TransitionName string `json:"transitionName"`
	Icon           string `json:"icon"`
	Label          string `json:"label"`
}

var reviewTypes = [...]struct {
	transitionName, chineseTag, englishTag, icon string
}{
	{"review-music", "乐评", "music-review", "music_note_2"},
	{"review-book", "书评", "book-review", "menu_book"},
	{"review-game", "游戏", "game", "sports_esports"},
	{"review-screen", "影评", "screen-review", "movie"},
}

func (n Note) ReviewIndicators() []ReviewIndicator {
	tags := make(map[string]bool, len(n.Tags))
	for _, tag := range n.Tags {
		tags[strings.ToLower(strings.TrimSpace(tag))] = true
	}

	var indicators []ReviewIndicator
	for _, review := range reviewTypes {
		label, fallback := review.chineseTag, review.englishTag
		if n.Lang == "en_US" {
			label, fallback = fallback, label
		}
		if !tags[label] {
			label = fallback
		}
		if tags[label] {
			indicators = append(indicators, ReviewIndicator{TransitionName: review.transitionName, Icon: review.icon, Label: label})
		}
	}
	return indicators
}
