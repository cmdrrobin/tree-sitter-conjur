package tree_sitter_conjur_test

import (
	"testing"

	tree_sitter "github.com/tree-sitter/go-tree-sitter"
	tree_sitter_conjur "github.com/cmdrrobin/tree-sitter-conjur/bindings/go"
)

func TestCanLoadGrammar(t *testing.T) {
	language := tree_sitter.NewLanguage(tree_sitter_conjur.Language())
	if language == nil {
		t.Errorf("Error loading Conjur grammar")
	}
}
