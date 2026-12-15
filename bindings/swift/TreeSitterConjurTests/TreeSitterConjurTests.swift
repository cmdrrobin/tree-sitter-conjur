import XCTest
import SwiftTreeSitter
import TreeSitterConjur

final class TreeSitterConjurTests: XCTestCase {
    func testCanLoadGrammar() throws {
        let parser = Parser()
        let language = Language(language: tree_sitter_conjur())
        XCTAssertNoThrow(try parser.setLanguage(language),
                         "Error loading Conjur grammar")
    }
}
