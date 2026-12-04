package search

import (
	"encoding/json"
	"fmt"
	"html/template"
	"os"

	"github.com/StatIndet/daybook/internal/content"
	"github.com/StatIndet/daybook/internal/morphable"
)

type IndexVersion struct {
	Title            string                    `json:"title"`
	Summary          string                    `json:"summary"`
	Text             string                    `json:"text,omitempty"`
	Tags             []string                  `json:"tags"`
	TagIDs           []string                  `json:"tagIDs"`
	Date             string                    `json:"date"`
	URL              string                    `json:"url"`
	ReadingTime      string                    `json:"readingTime,omitempty"`
	ReadingMinutes   int                       `json:"readingMinutes,omitempty"`
	Updated          string                    `json:"updated"`
	Slug             string                    `json:"slug"`
	Pinned           bool                      `json:"pinned"`
	ReviewIndicators []content.ReviewIndicator `json:"reviewIndicators,omitempty"`
	HasTranslation   bool                      `json:"hasTranslation"`
	TitleLayout      template.HTML             `json:"titleLayout"`
	Section          string                    `json:"section"`
	Location         string                    `json:"location,omitempty"`
}

type IndexItem struct {
	I18nKey  string                  `json:"i18n_key"`
	Versions map[string]IndexVersion `json:"versions"`
}

func BuildIndex(groups []*content.ArticleGroup, textByURL map[string]string, estimateReadingTime func(string) string, tagRegistry *content.TagRegistry, outputPath string, onProgress func(int)) error {
	items := make([]IndexItem, 0, len(groups))

	for i, group := range groups {
		versions := make(map[string]IndexVersion)
		hasTranslation := len(group.PublishedVersions()) > 1

		for lang, note := range group.Versions {
			if note.Draft {
				continue
			}

			var tagIDs []string
			var displayTags []string
			seenTags := make(map[string]bool)

			for _, rawTag := range note.Tags {
				canonicalID := tagRegistry.GetID(rawTag)
				if seenTags[canonicalID] {
					continue
				}
				seenTags[canonicalID] = true
				displayTags = append(displayTags, tagRegistry.GetTitle(canonicalID))
				tagIDs = append(tagIDs, canonicalID)
			}

			titleLayoutHTML := morphable.GenerateHTML(note.Title, note.URL, "title")
			readingTime := ""
			if note.Section != "memos" {
				readingTime = estimateReadingTime(note.Body)
			}

			versions[lang] = IndexVersion{
				Title:            note.Title,
				Summary:          note.Summary,
				Text:             textByURL[note.URL],
				Tags:             displayTags,
				TagIDs:           tagIDs,
				Date:             note.Date,
				URL:              note.URL,
				ReadingTime:      readingTime,
				ReadingMinutes:   note.ReadingMinutes,
				Updated:          note.Updated,
				Slug:             note.Slug,
				Pinned:           note.Pinned,
				ReviewIndicators: note.ReviewIndicators(),
				HasTranslation:   hasTranslation,
				TitleLayout:      titleLayoutHTML,
				Section:          note.Section,
				Location:         note.Location,
			}
		}

		if len(versions) > 0 {
			items = append(items, IndexItem{
				I18nKey:  group.I18nKey,
				Versions: versions,
			})
		}
		if onProgress != nil {
			onProgress(i + 1)
		}
	}

	data, err := json.Marshal(items)
	if err != nil {
		return fmt.Errorf("序列化搜索索引: %w", err)
	}

	if err := os.WriteFile(outputPath, data, 0644); err != nil {
		return fmt.Errorf("写入搜索索引文件: %w", err)
	}

	return nil
}
