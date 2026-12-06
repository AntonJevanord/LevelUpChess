#!/usr/bin/env python3
"""Reproduce the descriptive review of the uploaded six-point aggregates.

No engines, game histories, ownership claims, Elo or fitted material values.
"""
import argparse
import csv
import gzip
import hashlib
import io
import itertools
import json
import math
from pathlib import Path
import re
import statistics
import subprocess

ROOT = Path(__file__).resolve().parents[2]
PREFIX = ROOT / "experiments/balance/results/v20-six-point-001"
HEADERS = ["armyA", "armyB", "pairedGames", "wins", "draws", "losses",
           "availableScore", "whiteScore", "blackScore", "completePairs", "scheduledPairs"]
CONTEXT = {
    "experiments/designs/v20-army-selection-001.json": "e374027bc026d947203b6078bc7f81a901ee1c96b72a1624fd6c9d655b32c4b0",
    "scripts/balance/six-point-armies.js": "015ee0ef0e521f1d07f0d5a1f2b9df6661c696bdd69875e848fb6ef430595967",
}
PLACEMENT_CONTEXT = {
    "scripts/balance/v20-army-plan.js": "da08b352c017e922b9f05e23a75228426c5e03be803a14cd1a5f3cb761197020",
}
HOMES = {"pawn": ["c2", "e2", "g2"], "knight": ["b1", "g1"],
         "bishop": ["c1", "f1"], "rook": ["a1", "h1"], "queen": ["d1"]}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def lf(data):
    return data.replace(b"\r\n", b"\n")


def load_sources(prefix=PREFIX):
    manifest_file = Path(str(prefix) + ".sources.json")
    manifest_bytes = manifest_file.read_bytes()
    manifest = json.loads(manifest_bytes)
    if manifest.get("format") != "levelup-v20-upload-cell-sources-001":
        raise ValueError("Unexpected upload manifest format")
    receipts = {item["file"]: item["sha256LF"] for item in manifest["declarationContext"]}
    if receipts != CONTEXT:
        raise ValueError("Descriptive declaration receipts changed")
    for file, digest in {**CONTEXT, **PLACEMENT_CONTEXT}.items():
        if sha(lf((ROOT / file).read_bytes())) != digest:
            raise ValueError("Frozen descriptive declaration changed: " + file)
    inputs = {}
    for item in manifest["sources"]:
        file = manifest_file.parent / item["file"]
        if Path(item["file"]).name != item["file"] or file.is_symlink():
            raise ValueError("Use ordinary local archive files")
        stored = file.read_bytes()
        if len(stored) != item["archiveBytes"] or sha(stored) != item["archiveSha256"]:
            raise ValueError("Archive checksum changed: " + item["file"])
        raw = gzip.decompress(stored) if item["compression"] == "gzip" else stored
        if len(raw) != item["rawBytes"] or sha(raw) != item["rawSha256"]:
            raise ValueError("Uploaded bytes changed: " + item["role"])
        if item["role"] in inputs:
            raise ValueError("Duplicate source role")
        inputs[item["role"]] = raw
    if set(inputs) != {"cells.csv", "report.md", "report.json"}:
        raise ValueError("All three exact uploaded sources are required")
    return inputs, manifest, sha(lf(manifest_bytes))


def metadata():
    selection = json.loads((ROOT / "experiments/designs/v20-army-selection-001.json").read_text())
    bodies = {(x["family"], x["level"]): x for x in selection["board"] + selection["grants"]}
    # Pure composition enumeration; deliberately does not execute the runtime
    # plan, load its overlay, or authenticate an absent owned run manifest.
    code = "process.stdout.write(JSON.stringify(require('./scripts/balance/six-point-armies').enumerateSixPointArmies().armies))"
    recipes = json.loads(subprocess.check_output(["node", "-e", code], cwd=ROOT, text=True))
    armies = []
    for recipe in recipes:
        purchases = [{"label": bodies[(x["family"], x["level"])]["label"],
                      "family": x["family"], "level": x["level"]} for x in recipe["purchases"]]
        armies.append({"army": " + ".join(x["label"] for x in purchases), "key": recipe["key"],
                       "recipe": recipe["recipe"], "purchases": purchases})
    if len(armies) != 192 or len({x["army"] for x in armies}) != 192:
        raise ValueError("The declared 192-army universe changed")
    return armies


def validate_cells(raw, names):
    reader = csv.DictReader(io.StringIO(raw.decode("utf-8-sig"), newline=""))
    if reader.fieldnames != HEADERS:
        raise ValueError("Unexpected CSV header")
    indices = {name: i for i, name in enumerate(names)}
    rows, seen = [], set()
    for source in reader:
        if None in source or None in source.values():
            raise ValueError("A CSV row has missing or extra fields")
        a, b = source["armyA"], source["armyB"]
        if a not in indices or b not in indices or indices[a] >= indices[b] or (a, b) in seen:
            raise ValueError("Unknown, duplicated or noncanonical unordered matchup")
        seen.add((a, b))
        values = {}
        for key in ["pairedGames", "wins", "draws", "losses", "completePairs", "scheduledPairs"]:
            if not re.fullmatch(r"\d+", source[key]):
                raise ValueError("Invalid integer cell")
            values[key] = int(source[key])
        n, w, d, loss = (values[k] for k in ["pairedGames", "wins", "draws", "losses"])
        if values["scheduledPairs"] != 1 or n not in (0, 2) or values["completePairs"] != n // 2 or w + d + loss != n:
            raise ValueError("Invalid paired game or outcome counts")
        scores = {}
        for key in ["availableScore", "whiteScore", "blackScore"]:
            if not n:
                if source[key] != "":
                    raise ValueError("An unscored cell must have blank scores")
                scores[key] = None
            else:
                try:
                    scores[key] = float(source[key])
                except ValueError as exc:
                    raise ValueError("Invalid score") from exc
                if not math.isfinite(scores[key]) or not 0 <= scores[key] <= 1:
                    raise ValueError("Invalid score")
        if n:
            s, white, black = (scores[k] for k in ["availableScore", "whiteScore", "blackScore"])
            if white not in (0, .5, 1) or black not in (0, .5, 1):
                raise ValueError("Each physical color must describe one scored game")
            reconstructed = [white, black]
            if (reconstructed.count(1), reconstructed.count(.5), reconstructed.count(0)) != (w, d, loss):
                raise ValueError("Physical colors disagree with W/D/L")
            if abs(s - (w + .5 * d) / 2) > 1e-12 or abs(s - (white + black) / 2) > 1e-12:
                raise ValueError("Aggregate score disagrees with outcomes")
        rows.append({"armyA": a, "armyB": b, **values, **scores})
    if len(rows) != len(names) * (len(names) - 1) // 2:
        raise ValueError("The complete unordered matchup table is missing rows")
    return rows


def placements(army):
    """Relative homes from the pinned descriptive placement policy, not a run receipt."""
    used, locations = {}, {}
    for piece in sorted(army["purchases"], key=lambda p: -p["level"]):
        family = piece["family"]
        if family == "king":
            locations[piece["label"]] = "reserve"
        else:
            index = used.get(family, 0)
            locations[piece["label"]] = HOMES[family][index]
            used[family] = index + 1
    return locations


def summarize_contexts(contexts):
    diffs = [x["difference"] for x in contexts]
    return {"partnerContexts": len(contexts),
            "commonOpponentContexts": sum(x["commonOpponents"] for x in contexts),
            "meanDifference": statistics.mean(diffs) if diffs else None,
            "minDifference": min(diffs) if diffs else None, "maxDifference": max(diffs) if diffs else None,
            "positiveContexts": sum(x > 1e-12 for x in diffs), "negativeContexts": sum(x < -1e-12 for x in diffs),
            "tiedContexts": sum(abs(x) <= 1e-12 for x in diffs)}


def aggregate(rows, armies):
    names = [a["army"] for a in armies]
    by_name = {a["army"]: a for a in armies}
    matrix = {name: {} for name in names}
    stats = {name: {"wins": 0, "draws": 0, "losses": 0, "games": 0, "completePairs": 0,
                    "whitePoints": 0., "blackPoints": 0.} for name in names}
    physical = {"wins": 0, "draws": 0, "losses": 0}
    for row in rows:
        if not row["pairedGames"]:
            continue
        a, b, w, d, loss, ws, bs = (row[k] for k in ["armyA", "armyB", "wins", "draws", "losses", "whiteScore", "blackScore"])
        matrix[a][b] = row["availableScore"]
        matrix[b][a] = 1 - row["availableScore"]
        for name, wins, draws, losses, white, black in [(a, w, d, loss, ws, bs), (b, loss, d, w, 1-bs, 1-ws)]:
            q = stats[name]
            for key, value in [("wins", wins), ("draws", draws), ("losses", losses), ("games", 2),
                               ("completePairs", 1), ("whitePoints", white), ("blackPoints", black)]:
                q[key] += value
        for score in [ws, 1-bs]:
            physical[{1: "wins", .5: "draws", 0: "losses"}[score]] += 1
    standings = []
    for name in names:
        q = stats[name]
        if not q["games"]:
            raise ValueError("An army has no scored comparison")
        points = q["wins"] + .5*q["draws"]
        q.update(score=points/q["games"], whiteScore=q["whitePoints"]/q["completePairs"],
                 blackScore=q["blackPoints"]/q["completePairs"], scheduledPairs=len(names)-1,
                 scoreIfMissingLost=points/(2*(len(names)-1)),
                 scoreIfMissingWon=(points+2*(len(names)-1)-q["games"])/(2*(len(names)-1)))
        standings.append({**by_name[name], **q})
    standings.sort(key=lambda x: (-x["score"], x["army"]))
    for rank, row in enumerate(standings, 1):
        row["rank"] = rank
    pieces = {x["label"]: x for a in armies for x in a["purchases"]}
    def pooled(selected):
        games = sum(stats[name]["games"] for name in selected)
        return {"armies": len(selected), "games": games,
                **{k: sum(stats[name][k] for name in selected) for k in ["wins", "draws", "losses"]},
                "score": sum(stats[name]["wins"]+.5*stats[name]["draws"] for name in selected)/games,
                "whiteScore": sum(stats[name]["whitePoints"] for name in selected)/(games/2),
                "blackScore": sum(stats[name]["blackPoints"] for name in selected)/(games/2)}
    memberships = {name: {x["label"] for x in by_name[name]["purchases"]} for name in names}
    locations = {name: placements(by_name[name]) for name in names}
    piece_rows = [{"piece": p, "family": definition["family"], "level": definition["level"],
                   **pooled([name for name in names if p in memberships[name]])} for p, definition in pieces.items()]
    piece_rows.sort(key=lambda x: (x["level"], -x["score"], x["piece"]))
    labels_to_name = {tuple(sorted(labels)): name for name, labels in memberships.items()}
    swaps, swap_contexts = [], []
    for tier in [1, 2, 3]:
        options = sorted(p for p in pieces if pieces[p]["level"] == tier)
        for a, b in itertools.combinations(options, 2):
            contexts = []
            for team in names:
                if a not in memberships[team]:
                    continue
                other = labels_to_name.get(tuple(sorted((memberships[team]-{a}) | {b})))
                if not other or len(memberships[team]) != len(memberships[other]):
                    continue
                opponents = sorted(set(matrix[team]) & set(matrix[other]))
                if not opponents:
                    continue
                sa = statistics.mean(matrix[team][opponent] for opponent in opponents)
                sb = statistics.mean(matrix[other][opponent] for opponent in opponents)
                contexts.append({"level": tier, "pieceA": a, "pieceB": b,
                                 "partners": " + ".join(sorted(memberships[team]-{a})),
                                 "recipe": by_name[team]["recipe"],
                                 "stablePartnerPlacement": all(locations[team][p] == locations[other][p]
                                                               for p in memberships[team]-{a}),
                                 "armyA": team, "armyB": other, "commonOpponents": len(opponents),
                                 "scoreA": sa, "scoreB": sb, "difference": sa-sb})
            if not contexts:
                raise ValueError("A same-tier pair has no valid common context")
            stable = [x for x in contexts if x["stablePartnerPlacement"] and x["recipe"] == "one-each-level"]
            swaps.append({"level": tier, "pieceA": a, "pieceB": b, **summarize_contexts(contexts),
                          "stableRegular": summarize_contexts(stable)})
            swap_contexts.extend(contexts)
    recipes = sorted({a["recipe"] for a in armies})
    recipe_rows = [{"recipe": recipe, **pooled([name for name in names if by_name[name]["recipe"] == recipe])} for recipe in recipes]
    recipe_pairs = []
    for a, b in itertools.combinations(recipes, 2):
        scores = [matrix[team][other] for team in names if by_name[team]["recipe"] == a
                  for other in names if by_name[other]["recipe"] == b and other in matrix[team]]
        recipe_pairs.append({"recipeA": a, "recipeB": b, "completePairs": len(scores), "scoreA": statistics.mean(scores)})
    scored = sum(row["pairedGames"] for row in rows)
    physical.update(games=scored, score=(physical["wins"]+.5*physical["draws"])/scored)
    return {"coverage": {"armies": len(names), "uniqueMatchups": len(rows), "scoredGames": scored,
                          "scoredPairs": scored//2, "unscoredPairs": sum(not row["pairedGames"] for row in rows),
                          "minimumArmyPairs": min(x["completePairs"] for x in standings), "scheduledArmyPairs": len(names)-1},
            "physicalWhite": physical, "armies": standings, "pieces": piece_rows,
            "matchedSwaps": swaps, "recipeScores": recipe_rows, "recipeMatchups": recipe_pairs}, swap_contexts


def validate_report(raw, review):
    text = raw.decode("utf-8")
    header = re.search(r"(\d+)/(\d+) finalized; (\d+) scored games; (\d+) shared cases", text)
    expected = 2*review["coverage"]["uniqueMatchups"]
    if not header or tuple(map(int, header.groups())) != (expected, expected, review["coverage"]["scoredGames"], 1):
        raise ValueError("Uploaded report totals disagree with the cells")
    by_name = {x["army"]: x for x in review["armies"]}
    checked = set()
    for line in text.splitlines():
        columns = [x.strip() for x in line.strip().strip("|").split("|")]
        if not line.startswith("| ") or not columns or columns[0] not in by_name:
            continue
        if len(columns) != 6 or columns[0] in checked:
            raise ValueError("Invalid repeated report standing")
        checked.add(columns[0]); row = by_name[columns[0]]
        if columns[1] != f'{row["wins"]} / {row["draws"]} / {row["losses"]}' or columns[3] != f'{row["completePairs"]}/{row["scheduledPairs"]}':
            raise ValueError("Uploaded report W/D/L or coverage differs")
        for column, key in [(2, "score"), (4, "whiteScore"), (5, "blackScore")]:
            if not columns[column].endswith("%") or abs(float(columns[column][:-1])-100*row[key]) > .00500001:
                raise ValueError("Uploaded report score differs")
    if len(checked) != 40:
        raise ValueError("Expected forty uploaded leading/trailing standings")
    return len(checked)


def validate_json_report(raw, review, rows, armies):
    """Corroborate source summaries; reported identities do not authenticate journals."""
    report = json.loads(raw)
    coverage = review["coverage"]
    if report.get("schemaVersion") != 1 or report.get("format") != "levelup-v20-army-report-001" or report.get("targetOpenings") != 1:
        raise ValueError("Unexpected JSON report format or shared case count")
    expected_games = 2*coverage["uniqueMatchups"]
    if [report.get(k) for k in ["scheduledGames", "finalizedGames", "scoredGames"]] != [expected_games, expected_games, coverage["scoredGames"]]:
        raise ValueError("JSON report totals disagree with the cells")
    by_name = {row["army"]: row for row in review["armies"]}
    if len(report["armies"]) != len(armies):
        raise ValueError("JSON report army count differs")
    def equal(actual, expected):
        if expected is None:
            return actual is None
        return isinstance(actual, (int, float)) and math.isfinite(actual) and abs(actual-expected) < 1e-12
    for index, source in enumerate(report["armies"]):
        definition = armies[index]
        expected = by_name[definition["army"]]
        if source["index"] != index or source["key"] != definition["key"] or source["label"] != definition["army"]:
            raise ValueError("JSON army identity differs from the descriptive declaration")
        for key in ["games", "wins", "draws", "losses", "whitePoints", "blackPoints", "completePairs", "scheduledPairs", "whiteScore", "blackScore"]:
            if not equal(source[key], expected[key]):
                raise ValueError("JSON army summary disagrees with cells: "+key)
        if not equal(source["points"], expected["wins"]+.5*expected["draws"]) or not equal(source["availableScore"], expected["score"]):
            raise ValueError("JSON army points disagree with cells")
        full_score = expected["score"] if expected["completePairs"] == expected["scheduledPairs"] else None
        if not equal(source["score"], full_score):
            raise ValueError("JSON full-coverage army score differs")
    if len(report["matchups"]) != len(rows):
        raise ValueError("JSON matchup count differs")
    cells = {(row["armyA"], row["armyB"]): row for row in rows}
    for index, (a, b) in enumerate(itertools.combinations(range(len(armies)), 2)):
        source = report["matchups"][index]
        expected = cells[(armies[a]["army"], armies[b]["army"])]
        if (source["pairIndex"], source["a"], source["b"]) != (index, a, b):
            raise ValueError("JSON matchup index differs")
        for key in ["completePairs", "scheduledPairs", "wins", "draws", "losses", "availableScore", "whiteScore", "blackScore"]:
            if not equal(source[key], expected[key]):
                raise ValueError("JSON matchup disagrees with cells: "+key)
        if not equal(source["games"], expected["pairedGames"]) or not equal(source["score"], expected["availableScore"]):
            raise ValueError("JSON matchup score or games differs")
    latest = report["latestOutcomes"]
    if set(latest) != {"completed", "truncated", "aborted", "error"} or any(type(v) is not int or v < 0 for v in latest.values()) or sum(latest.values()) != expected_games:
        raise ValueError("JSON latest outcome accounting differs")
    if latest["truncated"] != coverage["unscoredPairs"] or latest["completed"]-coverage["scoredGames"] != coverage["unscoredPairs"] or latest["error"] or latest["aborted"]:
        raise ValueError("Unexpected omitted-pair composition for this archived review")
    for key in ["planHash", "engineSha256"]:
        if not re.fullmatch(r"[0-9a-f]{64}", report[key]):
            raise ValueError("Invalid declared digest")
    return {"armiesReproduced": len(armies), "matchupsReproduced": len(rows),
            "reportedSettings": report["settings"], "reportedRunId": report["runId"],
            "reportedPlanHash": report["planHash"], "reportedEngineSha256": report["engineSha256"],
            "latestOutcomes": latest, "historicalErrors": report["historicalErrors"], "records": report["records"],
            "excludedCompletedPartners": latest["completed"]-coverage["scoredGames"],
            "omittedPairAccounting": "The 56 latest truncations and 56 excluded completed partners imply one of each in every omitted pair; aggregate files do not identify which physical-color game was truncated."}


def csv_bytes(rows, fields):
    buffer = io.StringIO(newline="")
    writer = csv.DictWriter(buffer, fieldnames=fields, lineterminator="\n", extrasaction="ignore")
    writer.writeheader(); writer.writerows(rows)
    return buffer.getvalue().encode("utf-8")


def products(prefix=PREFIX):
    sources, manifest, manifest_sha = load_sources(prefix)
    armies = metadata()
    rows = validate_cells(sources["cells.csv"], [a["army"] for a in armies])
    review, contexts = aggregate(rows, armies)
    checked = validate_report(sources["report.md"], review)
    report_json = validate_json_report(sources["report.json"], review, rows, armies)
    review = {"schemaVersion": 1, "format": "levelup-v20-upload-cell-review-001",
              "sourcesManifestSha256LF": manifest_sha, "sourceReceipts": manifest["sources"],
              "declarationContext": manifest["declarationContext"],
              "placementContext": [{"file": file, "sha256LF": digest} for file, digest in PLACEMENT_CONTEXT.items()],
              "implementationSha256LF": sha(lf(Path(__file__).read_bytes())), "reportStandingsReproduced": checked,
              "jsonReport": report_json,
              "scope": "Uploaded aggregate outcomes only; reconstructed descriptive recipes are not authenticated owned run metadata.",
              "method": {"rawPieceScores": "Pool scored army outcomes containing each design; overlapping games and eligibility confound intrinsic strength.",
                         "matchedSwaps": "For each legal fixed-partner context, compare replacements against the intersection of scored opponents, then weight contexts equally. Excludes self and incomplete pairs.",
                         "stableRegular": "Restrict compared armies to one-each-level recipes and require each unchanged partner to retain its relative board square or reserve location; opponents remain all 192 armies.",
                         "deployment": "A same-family higher-cost purchase takes the first declared home; replacing a family may relocate another purchase.",
                         "uncertainty": "One shared case. Reciprocal views reuse physical games; no independent-game confidence intervals, material estimates or individual Elo are fitted."}, **review}
    army_fields = ["rank", "army", "recipe", "games", "wins", "draws", "losses", "score", "completePairs", "scheduledPairs", "whiteScore", "blackScore", "scoreIfMissingLost", "scoreIfMissingWon"]
    piece_fields = ["piece", "family", "level", "armies", "games", "wins", "draws", "losses", "score", "whiteScore", "blackScore"]
    swap_fields = ["level", "pieceA", "pieceB", "partners", "recipe", "stablePartnerPlacement", "armyA", "armyB", "commonOpponents", "scoreA", "scoreB", "difference"]
    return review, {".review.json": (json.dumps(review, indent=2, ensure_ascii=False, sort_keys=True)+"\n").encode(),
                    ".armies.csv": csv_bytes(review["armies"], army_fields),
                    ".pieces.csv": csv_bytes(review["pieces"], piece_fields),
                    ".swaps.csv": csv_bytes(contexts, swap_fields)}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prefix", type=Path, default=PREFIX, help="Archive/source and deterministic output prefix")
    parser.add_argument("--check", action="store_true", help="Compare existing products without writing")
    options = parser.parse_args(argv)
    review, outputs = products(options.prefix)
    for suffix, data in outputs.items():
        file = Path(str(options.prefix)+suffix)
        if options.check:
            if not file.is_file() or file.is_symlink() or lf(file.read_bytes()) != data:
                raise ValueError("Derived review changed: "+str(file))
        else:
            file.write_bytes(data)
    c = review["coverage"]
    print(f'{"Checked" if options.check else "Wrote"} 192 armies, {c["scoredGames"]} scored games, {c["unscoredPairs"]} unscored pairs; 40 report rows reproduced.')
    return review


if __name__ == "__main__":
    main()
