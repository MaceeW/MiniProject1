<?php
ini_set('display_errors', 1);
error_reporting(E_ALL);

header('Access-Control-Allow-Origin: *');
header('Content-Type: application/json; charset=utf-8');

function forEachCsvRow(string $fileName, array $requiredColumns, callable $visit): void {
    $path = __DIR__ . DIRECTORY_SEPARATOR . $fileName;
    if (!is_file($path) || !is_readable($path)) {
        throw new RuntimeException('Required data file is missing or unreadable: ' . $fileName);
    }

    $handle = fopen($path, 'r');
    if ($handle === false) {
        throw new RuntimeException('Could not open required data file: ' . $fileName);
    }

    try {
        $header = fgetcsv($handle, 0, ',', '"', '\\');
        if ($header === false) {
            throw new RuntimeException('Data file is empty: ' . $fileName);
        }

        $header[0] = preg_replace('/^\xEF\xBB\xBF/', '', $header[0]);
        $header = array_map('trim', $header);
        $missingColumns = array_diff($requiredColumns, $header);
        if ($missingColumns) {
            throw new RuntimeException(
                'Data file ' . $fileName . ' is missing columns: ' . implode(', ', $missingColumns)
            );
        }

        $rowNumber = 1;
        while (($values = fgetcsv($handle, 0, ',', '"', '\\')) !== false) {
            $rowNumber++;
            if ($values === [null]) {
                continue;
            }
            if (count($values) !== count($header)) {
                throw new RuntimeException('Malformed CSV row in ' . $fileName . ' at row ' . $rowNumber);
            }
            $visit(array_combine($header, $values));
        }
    } finally {
        fclose($handle);
    }
}

function csvNumber($value): float {
    return $value === null || trim((string)$value) === '' ? 0.0 : (float)$value;
}

function isUsableGame(array $row): bool {
    $season = (int)$row['season'];
    return $season >= 2017
        && $season <= 2026
        && !(csvNumber($row['team_score']) === 0.0 && csvNumber($row['opponent_score']) === 0.0);
}

function emptyStatsBucket(): array {
    return [
        'games' => 0,
        'wins' => 0,
        'margin' => 0.0,
        'fg' => 0.0,
        'to' => 0.0,
        'points' => 0.0,
        'opponent_points' => 0.0,
    ];
}

function addGameToBucket(array &$bucket, array $row): void {
    $score = csvNumber($row['team_score']);
    $opponentScore = csvNumber($row['opponent_score']);
    $bucket['games']++;
    $bucket['wins'] += $score > $opponentScore ? 1 : 0;
    $bucket['margin'] += $score - $opponentScore;
    $bucket['fg'] += csvNumber($row['fg_pct']);
    $bucket['to'] += csvNumber($row['turnovers']);
    $bucket['points'] += $score;
    $bucket['opponent_points'] += $opponentScore;
}

function formatRestBucket(string $label, array $stats): array {
    $games = $stats['games'];
    return [
        'rest_group' => $label,
        'games' => $games,
        'win_pct' => $games > 0 ? round(($stats['wins'] / $games) * 100, 1) : 0,
        'avg_margin' => $games > 0 ? round($stats['margin'] / $games, 1) : 0,
        'avg_fg_pct' => $games > 0 ? round($stats['fg'] / $games, 1) : 0,
        'avg_turnovers' => $games > 0 ? round($stats['to'] / $games, 1) : 0,
    ];
}

function readTeamNames(): array {
    $names = [];
    forEachCsvRow('cleaned_teams.csv', ['team_id', 'team_name'], function (array $row) use (&$names): void {
        $names[(string)$row['team_id']] = $row['team_name'];
    });
    return $names;
}

function readTeamColors(): array {
    $colors = [];
    forEachCsvRow(
        'colors.csv',
        ['team_id', 'primary_color_hex'],
        function (array $row) use (&$colors): void {
            $id = (string)$row['team_id'];
            $color = trim($row['primary_color_hex']);
            if (!preg_match('/^#[0-9A-Fa-f]{6}$/', $color)) {
                throw new RuntimeException('Invalid primary color in colors.csv for team ID ' . $id);
            }
            if (isset($colors[$id])) {
                throw new RuntimeException('Duplicate team ID in colors.csv: ' . $id);
            }
            $colors[$id] = $color;
        }
    );
    return $colors;
}

function readTeamStats(): array {
    $teams = [];
    forEachCsvRow(
        'cleaned_team_box.csv',
        ['season', 'team_id', 'team_name', 'home_away', 'team_score', 'opponent_score', 'fg_pct', 'turnovers'],
        function (array $row) use (&$teams): void {
            if (!isUsableGame($row)) {
                return;
            }

            $id = (string)$row['team_id'];
            if (!isset($teams[$id])) {
                $teams[$id] = [
                    'team_name' => $row['team_name'],
                    'home_games' => 0,
                    'away_games' => 0,
                    'home_wins' => 0,
                    'away_wins' => 0,
                    'home_margin' => 0.0,
                    'away_margin' => 0.0,
                    'total_games' => 0,
                    'wins' => 0,
                    'fg' => 0.0,
                ];
            }

            $teamScore = csvNumber($row['team_score']);
            $opponentScore = csvNumber($row['opponent_score']);
            $win = $teamScore > $opponentScore ? 1 : 0;
            $margin = $teamScore - $opponentScore;
            $teams[$id]['total_games']++;
            $teams[$id]['wins'] += $win;
            $teams[$id]['fg'] += csvNumber($row['fg_pct']);

            $venue = strtolower(trim($row['home_away']));
            if ($venue === 'home') {
                $teams[$id]['home_games']++;
                $teams[$id]['home_wins'] += $win;
                $teams[$id]['home_margin'] += $margin;
            } elseif ($venue === 'away') {
                $teams[$id]['away_games']++;
                $teams[$id]['away_wins'] += $win;
                $teams[$id]['away_margin'] += $margin;
            }
        }
    );
    return $teams;
}

function teamLabel(string $id, array $stats, array $teamNames): string {
    return isset($teamNames[$id]) ? $teamNames[$id] : $stats['team_name'];
}

try {
    $endpoint = isset($_GET['endpoint']) ? $_GET['endpoint'] : (isset($_GET['q']) ? $_GET['q'] : '');
    $response = [];

    if ($endpoint === 'line-chart' || $endpoint === 'seasons') {
        $groups = [];
        forEachCsvRow(
            'cleaned_team_box.csv',
            ['season', 'home_away', 'team_score', 'opponent_score', 'fg_pct', 'turnovers'],
            function (array $row) use (&$groups): void {
                if (!isUsableGame($row)) {
                    return;
                }
                $venue = strtolower(trim($row['home_away']));
                if ($venue !== 'home' && $venue !== 'away') {
                    return;
                }
                $season = (int)$row['season'];
                $key = $season . '|' . $venue;
                if (!isset($groups[$key])) {
                    $groups[$key] = ['season' => $season, 'team_home_away' => $venue] + emptyStatsBucket();
                }
                addGameToBucket($groups[$key], $row);
            }
        );

        $response = array_values($groups);
        usort($response, function (array $a, array $b): int {
            return $a['season'] === $b['season']
                ? strcmp($a['team_home_away'], $b['team_home_away'])
                : $a['season'] <=> $b['season'];
        });
        foreach ($response as &$group) {
            $games = $group['games'];
            $group['win_pct'] = $games > 0 ? round(($group['wins'] / $games) * 100, 1) : 0;
            $group['avg_margin'] = $games > 0 ? round($group['margin'] / $games, 1) : 0;
            $group['avg_pts'] = $games > 0 ? round($group['points'] / $games, 1) : 0;
            $group['opp_pts'] = $games > 0 ? round($group['opponent_points'] / $games, 1) : 0;
            $group['avg_fg_pct'] = $games > 0 ? round($group['fg'] / $games, 1) : 0;
            $group['avg_turnovers'] = $games > 0 ? round($group['to'] / $games, 1) : 0;
            unset($group['wins'], $group['margin'], $group['fg'], $group['to'], $group['points'], $group['opponent_points']);
        }
        unset($group);
    } elseif ($endpoint === 'beeswarm' || $endpoint === 'teams') {
        $teamNames = readTeamNames();
        $teamColors = readTeamColors();
        $teams = readTeamStats();
        foreach ($teams as $id => $stats) {
            if (
                !isset($teamNames[$id])
                || !isset($teamColors[$id])
                || $stats['home_games'] < 20
                || $stats['away_games'] < 20
            ) {
                continue;
            }
            $homePct = ($stats['home_wins'] / $stats['home_games']) * 100;
            $awayPct = ($stats['away_wins'] / $stats['away_games']) * 100;
            $response[] = [
                'team_location' => teamLabel($id, $stats, $teamNames),
                'home_win_pct' => round($homePct, 1),
                'away_win_pct' => round($awayPct, 1),
                'overall_win_pct' => round(($stats['wins'] / $stats['total_games']) * 100, 1),
                'home_games' => $stats['home_games'],
                'away_games' => $stats['away_games'],
                'total_games' => $stats['total_games'],
                'home_advantage' => round($homePct - $awayPct, 1),
                'avg_home_margin' => round($stats['home_margin'] / $stats['home_games'], 1),
                'avg_away_margin' => round($stats['away_margin'] / $stats['away_games'], 1),
                'avg_fg_pct' => round($stats['fg'] / $stats['total_games'], 1),
                'team_color' => $teamColors[$id],
            ];
        }
        usort($response, function (array $a, array $b): int {
            return $a['home_advantage'] <=> $b['home_advantage'];
        });
    } elseif ($endpoint === 'rest' || $endpoint === 'restvenue' || $endpoint === 'rest-detail') {
        $tier3Labels = [
            '0 days (Back-to-back)' => 'Consecutive day',
            '1 day off' => '1 day off',
            '2+ days off' => '2+ days off',
        ];
        $tier4Labels = [
            '0 days' => '0 days (Back-to-back)',
            '1 day' => '1 day off',
            '2-3 days' => '2-3 days off',
            '4+ days' => '4+ days off',
        ];
        $restStats = [];
        $detailStats = [];
        $venueStats = [];
        foreach ($tier3Labels as $label) {
            $restStats[$label] = emptyStatsBucket();
            foreach (['home', 'away'] as $venue) {
                $venueStats[$venue][$label] = emptyStatsBucket();
            }
        }
        foreach ($tier4Labels as $label) {
            $detailStats[$label] = emptyStatsBucket();
        }

        forEachCsvRow(
            'cleaned_team_box.csv',
            ['season', 'home_away', 'team_score', 'opponent_score', 'fg_pct', 'turnovers', 'rest_tier_3', 'rest_tier_4'],
            function (array $row) use (&$restStats, &$detailStats, &$venueStats, $tier3Labels, $tier4Labels): void {
                if (!isUsableGame($row)) {
                    return;
                }
                $tier3 = trim($row['rest_tier_3']);
                $tier4 = trim($row['rest_tier_4']);
                $venue = strtolower(trim($row['home_away']));
                if (isset($tier3Labels[$tier3])) {
                    addGameToBucket($restStats[$tier3Labels[$tier3]], $row);
                    if (isset($venueStats[$venue][$tier3Labels[$tier3]])) {
                        addGameToBucket($venueStats[$venue][$tier3Labels[$tier3]], $row);
                    }
                }
                if (isset($tier4Labels[$tier4])) {
                    addGameToBucket($detailStats[$tier4Labels[$tier4]], $row);
                }
            }
        );

        if ($endpoint === 'rest') {
            foreach ($tier3Labels as $label) {
                $response[] = formatRestBucket($label, $restStats[$label]);
            }
        } elseif ($endpoint === 'rest-detail') {
            foreach ($tier4Labels as $label) {
                $response[] = formatRestBucket($label, $detailStats[$label]);
            }
        } else {
            foreach (['home', 'away'] as $venue) {
                foreach ($tier3Labels as $label) {
                    $stats = $venueStats[$venue][$label];
                    $games = $stats['games'];
                    $response[] = [
                        'team_home_away' => $venue,
                        'rest_group' => $label,
                        'games' => $games,
                        'win_pct' => $games > 0 ? round(($stats['wins'] / $games) * 100, 1) : 0,
                        'avg_margin' => $games > 0 ? round($stats['margin'] / $games, 1) : 0,
                    ];
                }
            }
        }
    } elseif ($endpoint === 'home-tables') {
        $teamNames = readTeamNames();
        $teams = readTeamStats();
        $overall = [];
        $bySeason = [];
        forEachCsvRow(
            'cleaned_team_box.csv',
            ['season', 'home_away', 'team_score', 'opponent_score', 'fg_pct', 'turnovers'],
            function (array $row) use (&$overall, &$bySeason): void {
                if (!isUsableGame($row)) {
                    return;
                }
                $venue = strtolower(trim($row['home_away']));
                if ($venue !== 'home' && $venue !== 'away') {
                    return;
                }
                if (!isset($overall[$venue])) {
                    $overall[$venue] = emptyStatsBucket();
                }
                addGameToBucket($overall[$venue], $row);
                if ($venue === 'home') {
                    $season = (int)$row['season'];
                    if (!isset($bySeason[$season])) {
                        $bySeason[$season] = emptyStatsBucket();
                    }
                    addGameToBucket($bySeason[$season], $row);
                }
            }
        );

        $overallRows = [];
        foreach ($overall as $venue => $stats) {
            $games = $stats['games'];
            $overallRows[] = [
                'team_home_away' => $venue,
                'total_games' => $games,
                'win_rate_pct' => round(($stats['wins'] / $games) * 100, 1),
                'avg_scoring_margin' => round($stats['margin'] / $games, 1),
            ];
        }
        $bySeasonRows = [];
        ksort($bySeason);
        foreach ($bySeason as $season => $stats) {
            $games = $stats['games'];
            $bySeasonRows[] = [
                'season' => $season,
                'home_win_pct' => round(($stats['wins'] / $games) * 100, 1),
                'avg_home_margin' => round($stats['margin'] / $games, 1),
            ];
        }
        $byTeamRows = [];
        foreach ($teams as $id => $stats) {
            if (
                !isset($teamNames[$id])
                || $stats['home_games'] < 20
                || $stats['away_games'] < 20
            ) {
                continue;
            }
            $homePct = ($stats['home_wins'] / $stats['home_games']) * 100;
            $awayPct = ($stats['away_wins'] / $stats['away_games']) * 100;
            $byTeamRows[] = [
                'team_short_display_name' => teamLabel($id, $stats, $teamNames),
                'home_games' => $stats['home_games'],
                'away_games' => $stats['away_games'],
                'home_win_pct' => round($homePct, 1),
                'away_win_pct' => round($awayPct, 1),
                'pct_diff' => round($homePct - $awayPct, 1),
            ];
        }
        usort($byTeamRows, function (array $a, array $b): int {
            return $b['pct_diff'] <=> $a['pct_diff'];
        });
        $response = [
            'overall' => $overallRows,
            'by_season' => $bySeasonRows,
            'by_team' => $byTeamRows,
        ];
    } else {
        $response = ['error' => 'Invalid endpoint'];
    }

    $json = json_encode($response);
    if ($json === false) {
        throw new RuntimeException('Could not encode the API response as JSON.');
    }
    echo $json;
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode([
        'error' => 'Backend Execution Failed',
        'detail' => $e->getMessage(),
    ]);
}
?>
