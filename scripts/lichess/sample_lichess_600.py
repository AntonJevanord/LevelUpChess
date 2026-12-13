#!/usr/bin/env python3
"""Stream the official Lichess puzzle CSV and build a balanced 600-puzzle benchmark.

Install: py -m pip install chess zstandard
Run:     py sample_lichess_600.py --output-dir puzzle-results/lichess-600
Optional: --input path/to/lichess_db_puzzle.csv.zst (or uncompressed .csv)
"""
import argparse
import csv
import io
import json
import random
import sys
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen

try:
    import chess
    import zstandard as zstd
except ImportError:
    sys.exit('Missing dependencies. Install with: py -m pip install chess zstandard')

SOURCE_URL = 'https://database.lichess.org/lichess_db_puzzle.csv.zst'
GROUPS = ['mate_1', 'mate_2', 'mate_3', 'material_1', 'material_2', 'material_3']
BANDS = [(0, 899), (900, 1299), (1300, 1699), (1700, 2099), (2100, 100000)]
VALUES = {
    chess.PAWN: 100, chess.KNIGHT: 300, chess.BISHOP: 300,
    chess.ROOK: 500, chess.QUEEN: 900, chess.KING: 0
}


def material(board, color):
    return sum(VALUES[p.piece_type] * (1 if p.color == color else -1)
               for p in board.piece_map().values())


def band_index(rating):
    return next(i for i, (lo, hi) in enumerate(BANDS) if lo <= rating <= hi)


def categorize(row, min_gain):
    """Return category, corrected start FEN, side, solution, net material gain.

    The first CSV move is the blunder/setup move, not the puzzle solution.
    We require exactly 1, 2 or 3 solver moves, ending on a solver move.
    """
    tags = set(row['Themes'].split())
    moves = row['Moves'].split()
    if len(moves) not in (2, 4, 6):
        return None
    n = len(moves) // 2
    if 'mate' in tags:
        if f'mateIn{n}' not in tags:
            return None
        kind = 'mate'
    elif ('advantage' in tags or 'crushing' in tags) and 'equality' not in tags:
        kind = 'material'
    else:
        return None

    try:
        board = chess.Board(row['FEN'])
        if board.is_game_over():
            return None
        board.push_uci(moves[0])
        if board.is_game_over():
            return None
        start_fen = board.fen(en_passant='fen')
        solver = board.turn
        initial = material(board, solver)
        for uci in moves[1:]:
            board.push_uci(uci)  # rejects illegal moves
        final_gain = material(board, solver) - initial
    except (ValueError, AssertionError, KeyError):
        return None

    if kind == 'mate':
        if not board.is_checkmate() or board.turn == solver:
            return None
    else:
        # A material puzzle must show a realized net gain along Lichess's line,
        # not merely a positional advantage or avoided loss.
        if board.is_checkmate() or final_gain < min_gain:
            return None

    category = f'{kind}_{n}'
    return {
        'category': category,
        'id': row['PuzzleId'],
        'fen': start_fen,
        'sourceFenBeforeBlunder': row['FEN'],
        'setupMove': moves[0],
        'solution': moves[1:],
        'solverMoves': n,
        'solverColor': 'w' if solver == chess.WHITE else 'b',
        'materialGainCpAlongSolution': final_gain,
        'rating': int(row['Rating']),
        'ratingDeviation': int(row['RatingDeviation']),
        'popularity': int(row['Popularity']),
        'plays': int(row['NbPlays']),
        'themes': sorted(tags),
        'url': f"https://lichess.org/training/{row['PuzzleId']}",
        'gameUrl': row.get('GameUrl', ''),
    }


def rows_from_source(input_path):
    if input_path:
        source = open(input_path, 'rb')
    else:
        print('Streaming official Lichess puzzle database (no full download needed)...', flush=True)
        request = Request(SOURCE_URL, headers={'User-Agent': 'LevelupChess-benchmark-sampler/1.0'})
        source = urlopen(request, timeout=90)
    with closing(source):
        if input_path and not str(input_path).endswith('.zst'):
            with io.TextIOWrapper(source, encoding='utf-8', newline='') as text:
                yield from csv.DictReader(text)
        else:
            dctx = zstd.ZstdDecompressor()
            with dctx.stream_reader(source) as decoded:
                with io.TextIOWrapper(decoded, encoding='utf-8', newline='') as text:
                    yield from csv.DictReader(text)


def select_balanced(reservoirs, target, rng):
    """Select from rating bands in round robin; fill unused quotas elsewhere."""
    chosen = []
    by_band = [list(p) for p in reservoirs]
    for b in by_band:
        rng.shuffle(b)
    while len(chosen) < target and any(by_band):
        # Rotate priority for minor fairness improvement.
        for b in by_band:
            if b and len(chosen) < target:
                chosen.append(b.pop())
    return chosen


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', help='Existing .csv.zst or .csv, otherwise stream Lichess')
    parser.add_argument('--output-dir', default='puzzle-results/lichess-600')
    parser.add_argument('--per-group', type=int, default=100)
    parser.add_argument('--min-gain', type=int, default=200,
                        help='Minimum material gain in centipawns for material categories')
    parser.add_argument('--min-plays', type=int, default=100)
    parser.add_argument('--min-popularity', type=int, default=70)
    parser.add_argument('--max-deviation', type=int, default=150)
    parser.add_argument('--seed', type=int, default=20261213)
    parser.add_argument('--max-rows', type=int, default=0,
                        help='Optional early stop for quick smoke tests (0=all)')
    args = parser.parse_args()
    if args.per_group < 1 or args.min_gain < 1:
        parser.error('per-group and min-gain must be positive')

    rng = random.Random(args.seed)
    seen = {g: [0] * len(BANDS) for g in GROUPS}
    # Reservoir sampling retains a random sample from all eligible puzzles
    # across the whole database, not just the first matching IDs.
    pools = {g: [[] for _ in BANDS] for g in GROUPS}
    inspected = 0
    for row in rows_from_source(args.input):
        inspected += 1
        if args.max_rows and inspected > args.max_rows:
            break
        try:
            rating = int(row['Rating'])
            if (int(row['NbPlays']) < args.min_plays or
                int(row['Popularity']) < args.min_popularity or
                int(row['RatingDeviation']) > args.max_deviation):
                continue
            result = categorize(row, args.min_gain)
        except (ValueError, KeyError):
            continue
        if result is None:
            continue
        group = result['category']
        band = band_index(rating)
        seen[group][band] += 1
        n = seen[group][band]
        pool = pools[group][band]
        if len(pool) < args.per_group:
            pool.append(result)
        else:
            j = rng.randrange(n)
            if j < args.per_group:
                pool[j] = result
        if inspected % 250000 == 0:
            print(f'Processed {inspected:,} CSV entries...', flush=True)
    output = []
    counts = {}
    for group in GROUPS:
        sampled = select_balanced(pools[group], args.per_group, rng)
        counts[group] = len(sampled)
        output += sampled
    rng.shuffle(output)
    outdir = Path(args.output_dir)
    outdir.mkdir(parents=True, exist_ok=True)
    meta = {
        'format': 'levelup-lichess-benchmark-001',
        'createdAt': datetime.now(timezone.utc).isoformat(),
        'source': SOURCE_URL if not args.input else str(args.input),
        'license': 'CC0 (Lichess open database)',
        'puzzleFenConvention': 'After CSV setupMove; solution starts with solver move',
        'materialConvention': 'Relative net board-material change from corrected starting FEN to final listed solver move',
        'materialCaveat': 'Material gain along listed solution is NOT an independent guarantee of forced gain against every defense',
        'filter': {'minGainCp': args.min_gain, 'minPlays': args.min_plays,
                   'minPopularity': args.min_popularity, 'maxRatingDeviation': args.max_deviation},
        'seed': args.seed,
        'inspectedRows': inspected,
        'counts': counts,
        'total': len(output),
        'puzzles': output
    }
    json_path = outdir / 'lichess-600.json'
    csv_path = outdir / 'lichess-600.csv'
    json_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    keys = ['category', 'id', 'fen', 'solverColor', 'solverMoves', 'solution',
            'materialGainCpAlongSolution', 'rating', 'ratingDeviation', 'popularity',
            'plays', 'themes', 'url', 'gameUrl', 'sourceFenBeforeBlunder', 'setupMove']
    with csv_path.open('w', newline='', encoding='utf-8') as fh:
        writer = csv.DictWriter(fh, fieldnames=keys)
        writer.writeheader()
        for p in output:
            writer.writerow({k: ' '.join(p[k]) if isinstance(p[k], list) else p[k] for k in keys})
    print(f'Examined {inspected:,} rows. Selected {len(output)} puzzles:')
    for g in GROUPS:
        print(f'  {g}: {counts[g]}/{args.per_group} (eligible by rating band: {seen[g]})')
    print(f'JSON: {json_path.resolve()}')
    print(f'CSV:  {csv_path.resolve()}')
    if any(counts[g] < args.per_group for g in GROUPS):
        sys.exit('Not enough qualifying puzzles in one or more groups. Try relaxed filters.')


if __name__ == '__main__':
    main()
