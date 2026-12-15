/*
 * External scanner for tree-sitter-conjur.
 *
 * Tracks a stack of indentation levels and emits zero-width _newline,
 * _indent and _dedent tokens, Python style. A block sequence dash (`- `)
 * opens a new level at the column of the item's content, so every sequence
 * item is closed by exactly one _dedent. Also lexes `|` / `>` block scalars,
 * whose extent depends on indentation.
 */

#include "tree_sitter/alloc.h"
#include "tree_sitter/array.h"
#include "tree_sitter/parser.h"

#include <stdint.h>
#include <string.h>

enum TokenType {
  NEWLINE,
  INDENT,
  DEDENT,
  DASH,
  DASH_BARE,
  BLOCK_SCALAR,
  ERROR_SENTINEL,
};

typedef struct {
  // Column at which content of this level starts.
  int16_t indent;
  // Column a block scalar's content must be indented beyond.
  int16_t parent;
} Level;

typedef struct {
  Array(Level) levels;
} Scanner;

static inline void advance(TSLexer *lexer) { lexer->advance(lexer, false); }

static inline void skip(TSLexer *lexer) { lexer->advance(lexer, true); }

static inline bool is_eol(TSLexer *lexer) {
  return lexer->eof(lexer) || lexer->lookahead == '\n' || lexer->lookahead == '\r';
}

static void reset(Scanner *scanner) {
  array_clear(&scanner->levels);
  array_push(&scanner->levels, ((Level){.indent = 0, .parent = 0}));
}

static bool scan_block_scalar(Scanner *scanner, TSLexer *lexer) {
  int16_t parent = array_back(&scanner->levels)->parent;

  advance(lexer); // `|` or `>`
  while (lexer->lookahead == '+' || lexer->lookahead == '-' ||
         (lexer->lookahead >= '0' && lexer->lookahead <= '9')) {
    advance(lexer);
  }
  while (lexer->lookahead == ' ' || lexer->lookahead == '\t') advance(lexer);
  if (lexer->lookahead == '#') {
    while (!is_eol(lexer)) advance(lexer);
  }
  if (!is_eol(lexer)) return false;
  lexer->mark_end(lexer);

  int32_t content_indent = -1;
  while (!lexer->eof(lexer)) {
    if (lexer->lookahead == '\r') advance(lexer);
    if (lexer->lookahead == '\n') advance(lexer);

    int32_t column = 0;
    while (lexer->lookahead == ' ') {
      advance(lexer);
      column++;
    }
    if (lexer->eof(lexer)) break;
    if (lexer->lookahead == '\n' || lexer->lookahead == '\r') continue; // blank line

    if (content_indent < 0) {
      if (column <= parent) break;
      content_indent = column;
    } else if (column < content_indent) {
      break;
    }

    while (!is_eol(lexer)) advance(lexer);
    lexer->mark_end(lexer);
  }

  lexer->result_symbol = BLOCK_SCALAR;
  return true;
}

void *tree_sitter_conjur_external_scanner_create(void) {
  Scanner *scanner = ts_calloc(1, sizeof(Scanner));
  array_init(&scanner->levels);
  reset(scanner);
  return scanner;
}

void tree_sitter_conjur_external_scanner_destroy(void *payload) {
  Scanner *scanner = (Scanner *)payload;
  array_delete(&scanner->levels);
  ts_free(scanner);
}

unsigned tree_sitter_conjur_external_scanner_serialize(void *payload, char *buffer) {
  Scanner *scanner = (Scanner *)payload;
  // The root level is implicit.
  uint32_t count = scanner->levels.size - 1;
  uint32_t max = TREE_SITTER_SERIALIZATION_BUFFER_SIZE / sizeof(Level);
  if (count > max) count = max;
  memcpy(buffer, scanner->levels.contents + 1, count * sizeof(Level));
  return count * sizeof(Level);
}

void tree_sitter_conjur_external_scanner_deserialize(void *payload, const char *buffer,
                                                     unsigned length) {
  Scanner *scanner = (Scanner *)payload;
  reset(scanner);
  uint32_t count = length / sizeof(Level);
  for (uint32_t i = 0; i < count; i++) {
    Level level;
    memcpy(&level, buffer + i * sizeof(Level), sizeof(Level));
    array_push(&scanner->levels, level);
  }
}

bool tree_sitter_conjur_external_scanner_scan(void *payload, TSLexer *lexer,
                                              const bool *valid_symbols) {
  Scanner *scanner = (Scanner *)payload;

  // Let the parser recover from errors without zero-width tokens.
  if (valid_symbols[ERROR_SENTINEL]) return false;

  lexer->mark_end(lexer);

  bool found_end_of_line = false;
  int32_t indent = 0;
  int32_t first_comment_indent = -1;

  for (;;) {
    if (lexer->eof(lexer)) {
      found_end_of_line = true;
      indent = 0;
      break;
    }
    int32_t c = lexer->lookahead;
    if (c == '\n') {
      found_end_of_line = true;
      indent = 0;
      skip(lexer);
    } else if (c == ' ' || c == '\t') {
      indent++;
      skip(lexer);
    } else if (c == '\r' || c == '\f') {
      indent = 0;
      skip(lexer);
    } else if (c == '#') {
      if (first_comment_indent == -1) first_comment_indent = indent;
      while (!lexer->eof(lexer) && lexer->lookahead != '\n') skip(lexer);
    } else {
      break;
    }
  }

  if (found_end_of_line) {
    Level *top = array_back(&scanner->levels);

    if (valid_symbols[INDENT] && indent > top->indent) {
      array_push(&scanner->levels, ((Level){.indent = indent, .parent = indent}));
      lexer->result_symbol = INDENT;
      return true;
    }

    // Wait with a dedent until comments that still belong to the current
    // block have been consumed.
    if (valid_symbols[DEDENT] && indent < top->indent && scanner->levels.size > 1 &&
        first_comment_indent < top->indent) {
      array_pop(&scanner->levels);
      lexer->result_symbol = DEDENT;
      return true;
    }

    if (valid_symbols[NEWLINE]) {
      lexer->result_symbol = NEWLINE;
      return true;
    }
  }

  // A comment was skipped: let the internal lexer produce it first.
  if (first_comment_indent != -1) return false;

  if ((valid_symbols[DASH] || valid_symbols[DASH_BARE]) && lexer->lookahead == '-') {
    int32_t column = (int32_t)lexer->get_column(lexer);
    advance(lexer);
    int32_t c = lexer->lookahead;
    if (c != ' ' && c != '\t' && !is_eol(lexer)) return false;
    lexer->mark_end(lexer);

    int32_t spaces = 0;
    while (lexer->lookahead == ' ' || lexer->lookahead == '\t') {
      advance(lexer);
      spaces++;
    }

    if (is_eol(lexer) || lexer->lookahead == '#') {
      if (!valid_symbols[DASH_BARE]) return false;
      lexer->result_symbol = DASH_BARE;
      return true;
    }

    if (!valid_symbols[DASH]) return false;
    array_push(&scanner->levels,
               ((Level){.indent = (int16_t)(column + 1 + spaces), .parent = (int16_t)column}));
    lexer->result_symbol = DASH;
    return true;
  }

  if (valid_symbols[BLOCK_SCALAR] && (lexer->lookahead == '|' || lexer->lookahead == '>')) {
    return scan_block_scalar(scanner, lexer);
  }

  return false;
}
