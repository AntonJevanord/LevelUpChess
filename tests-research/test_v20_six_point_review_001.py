"""Checks for the scoped archived aggregate review; no engine or game generation."""
import copy
import csv
import importlib.util
import io
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("six_point_review", ROOT / "scripts/analysis/review-v20-six-point-001.py")
review = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(review)


def fixture_csv(rows):
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(review.HEADERS)
    writer.writerows(rows)
    return buffer.getvalue().encode()


class AggregateFixtureTests(unittest.TestCase):
    def setUp(self):
        self.names = ["A + Partner", "B + Partner", "Third"]
        self.cells = [
            [self.names[0], self.names[1], 2, 2, 0, 0, 1, 1, 1, 1, 1],
            [self.names[0], self.names[2], 2, 0, 1, 1, .25, .5, 0, 1, 1],
            [self.names[1], self.names[2], 2, 1, 1, 0, .75, 1, .5, 1, 1],
        ]
        partner = {"label": "Partner", "family": "king", "level": 2}
        self.armies = [
            {"army": self.names[0], "key": "a", "recipe": "one-each-level", "purchases": [
                {"label": "A", "family": "knight", "level": 1}, partner]},
            {"army": self.names[1], "key": "b", "recipe": "one-each-level", "purchases": [
                {"label": "B", "family": "rook", "level": 1}, partner]},
            {"army": self.names[2], "key": "c", "recipe": "king6", "purchases": [
                {"label": "Third", "family": "king", "level": 6}]},
        ]

    def test_reciprocal_scores_and_physical_color_accounting(self):
        rows = review.validate_cells(fixture_csv(self.cells), self.names)
        result, contexts = review.aggregate(rows, self.armies)
        self.assertEqual(result["coverage"]["scoredGames"], 6)
        self.assertEqual((result["physicalWhite"]["wins"], result["physicalWhite"]["draws"], result["physicalWhite"]["losses"]), (3, 2, 1))
        self.assertAlmostEqual(result["physicalWhite"]["score"], 4/6)
        standings = {row["army"]: row for row in result["armies"]}
        self.assertEqual(standings[self.names[0]]["score"], .625)
        self.assertEqual(standings[self.names[1]]["score"], .375)
        # Their mutual 2-0 is deliberately excluded; only Third is a common opponent.
        self.assertEqual(len(contexts), 1)
        self.assertEqual(contexts[0]["commonOpponents"], 1)
        self.assertEqual(contexts[0]["difference"], -.5)
        self.assertTrue(contexts[0]["stablePartnerPlacement"])
        self.assertEqual(result["matchedSwaps"][0]["stableRegular"]["meanDifference"], -.5)
        shared = next(row for row in result["pieces"] if row["piece"] == "Partner")
        self.assertEqual(shared["games"], 8)  # Raw membership includes overlapping games.
        self.assertEqual(shared["score"], .5)

    def test_bad_shape_duplicates_and_missing_matchups_are_rejected(self):
        for rows in [self.cells[:-1], self.cells + [self.cells[0]],
                     [self.cells[0] + ["extra"], *self.cells[1:]],
                     [self.cells[0][:-1], *self.cells[1:]]]:
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                review.validate_cells(fixture_csv(rows), self.names)

    def test_disagreeing_colors_and_partial_scores_are_rejected(self):
        wrong = copy.deepcopy(self.cells)
        wrong[0][7] = 0  # WDL still says two wins.
        with self.assertRaisesRegex(ValueError, "Physical colors"):
            review.validate_cells(fixture_csv(wrong), self.names)
        wrong[0] = [self.names[0], self.names[1], 0, 0, 0, 0, .5, "", "", 0, 1]
        with self.assertRaisesRegex(ValueError, "blank scores"):
            review.validate_cells(fixture_csv(wrong), self.names)

    def test_higher_cost_same_family_purchase_relocates_partner(self):
        partner = {"label": "Partner", "level": 2, "family": "knight"}
        first = review.placements({"purchases": [partner, {"label": "High", "level": 3, "family": "knight"}]})
        second = review.placements({"purchases": [partner, {"label": "High", "level": 3, "family": "rook"}]})
        self.assertEqual(first["Partner"], "g1")
        self.assertEqual(second["Partner"], "b1")


class ArchivedReviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.result, cls.outputs = review.products()

    def test_complete_archive_counts_and_report_reconciliation(self):
        result = self.result
        self.assertEqual(result["coverage"], {"armies": 192, "uniqueMatchups": 18336, "scoredGames": 36560,
                         "scoredPairs": 18280, "unscoredPairs": 56, "minimumArmyPairs": 187, "scheduledArmyPairs": 191})
        self.assertEqual(result["reportStandingsReproduced"], 40)
        self.assertEqual(result["jsonReport"]["matchupsReproduced"], 18336)
        self.assertEqual(result["jsonReport"]["latestOutcomes"], {"completed": 36616, "truncated": 56, "aborted": 0, "error": 0})
        self.assertEqual(result["jsonReport"]["excludedCompletedPartners"], 56)
        self.assertEqual(result["armies"][0]["army"], "Cavalier + Nightrider + Ranger")
        self.assertEqual(result["armies"][-1]["army"], "Duchess + Wayfarer + Crusader")

    def test_stable_partner_restriction_matches_independent_review(self):
        cases = [("Cavalier", "Duchess", 23, 6.6576892796924465),
                 ("Harrier", "Nightrider", 19, -9.552306718644315),
                 ("Amazon", "Ranger", 15, -9.087765206263109),
                 ("Ranger", "Vanguard", 14, 9.15548390619438),
                 ("Matriarch", "Nightrider", 19, -1.0907344253779723)]
        for a, b, count, pp in cases:
            with self.subTest(a=a, b=b):
                row = next(x["stableRegular"] for x in self.result["matchedSwaps"] if x["pieceA"] == a and x["pieceB"] == b)
                self.assertEqual(row["partnerContexts"], count)
                self.assertAlmostEqual(100*row["meanDifference"], pp, places=10)

    def test_report_tampering_is_rejected(self):
        sources, _, _ = review.load_sources()
        armies = review.metadata()
        rows = review.validate_cells(sources["cells.csv"], [x["army"] for x in armies])
        report = json.loads(sources["report.json"])
        report["matchups"][0]["whiteScore"] = 0
        with self.assertRaisesRegex(ValueError, "JSON matchup disagrees"):
            review.validate_json_report(json.dumps(report).encode(), self.result, rows, armies)
        markdown = sources["report.md"].replace(b"227 / 64 / 89", b"228 / 64 / 88")
        self.assertNotEqual(markdown, sources["report.md"])
        with self.assertRaisesRegex(ValueError, "W/D/L"):
            review.validate_report(markdown, self.result)

    def test_archived_derived_files_are_deterministic(self):
        for suffix, data in self.outputs.items():
            with self.subTest(suffix=suffix):
                self.assertEqual(review.lf(Path(str(review.PREFIX)+suffix).read_bytes()), data)


if __name__ == "__main__":
    unittest.main()
