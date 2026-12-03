package site

import (
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"
	"strings"

	"github.com/StatIndet/daybook/internal/config"
	"github.com/StatIndet/daybook/internal/content"
	"github.com/StatIndet/daybook/internal/i18n"
)

type standalonePages struct {
	primary content.Page
	english content.Page
}

func loadStandalonePages(dir, name string, optional bool) (standalonePages, error) {
	read := func(basename string, optional bool) (content.Page, error) {
		page, err := content.ParsePageFile(filepath.Join(dir, basename))
		if optional && errors.Is(err, fs.ErrNotExist) {
			return content.Page{}, nil
		}
		if err != nil {
			return content.Page{}, fmt.Errorf("读取 %s: %w", basename, err)
		}
		return page, nil
	}
	primary, err := read(name+".md", optional)
	if err != nil {
		return standalonePages{}, err
	}
	english, err := read(name+"-en.md", true)
	if err != nil {
		return standalonePages{}, err
	}
	return standalonePages{primary: primary, english: english}, nil
}

func (pages standalonePages) forLanguage(lang string) content.Page {
	if lang == "en_US" && pages.english.SourcePath != "" {
		return pages.english
	}
	return pages.primary
}

func (pages standalonePages) hasTranslation() bool {
	return pages.primary.SourcePath != "" && pages.english.SourcePath != ""
}

func pageLastModified(page content.Page) string {
	if page.Updated != "" {
		return page.Updated
	}
	return page.Date
}

func pageDescription(cfg config.SEOConfig, lang, page string) string {
	if description := strings.TrimSpace(cfg.Pages[page].Description[lang]); description != "" {
		return description
	}
	return i18n.T(lang, "seo."+page+".description")
}
