<?php
// Force strict error reporting
ini_set('display_errors', 1);
error_reporting(E_ALL);

header('Access-Control-Allow-Origin: *');
header('Content-Type: application/json');

function formatRestBucket(string $label, array $d): array {
    $g = $d['games'];
    return [
        'rest_group' => $label,
        'games' => $g,
        'win_pct' => $g > 0 ? round(($d['wins'] / $g) * 100, 1) : 0,
        'avg_margin' => $g > 0 ? round($d['margin'] / $g, 1) : 0,
        'avg_fg_pct' => $g > 0 ? round($d['fg'] / $g, 1) : 0,
        'avg_turnovers' => $g > 0 ? round($d['to'] / $g, 1) : 0,
    ];
}

try {
    require_once __DIR__ . '/db.php';

    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

    $endpoint = isset($_GET['endpoint']) ? $_GET['endpoint'] : (isset($_GET['q']) ? $_GET['q'] : '');

    if ($endpoint === 'line-chart' || $endpoint === 'seasons') {
        $stmt = $pdo->query("
            SELECT
                season,
                LOWER(TRIM(team_home_away)) AS team_home_away,
                COUNT(*) AS games,
                COALESCE(ROUND(100 * AVG(CASE WHEN team_score > opponent_team_score THEN 1 ELSE 0 END), 1), 0) AS win_pct,
                COALESCE(ROUND(AVG(CAST(team_score AS DECIMAL(10, 2)) - CAST(opponent_team_score AS DECIMAL(10, 2))), 1), 0) AS avg_margin,
                COALESCE(ROUND(AVG(CAST(team_score AS DECIMAL(10, 2))), 1), 0) AS avg_pts,
                COALESCE(ROUND(AVG(CAST(opponent_team_score AS DECIMAL(10, 2))), 1), 0) AS opp_pts,
                COALESCE(ROUND(AVG(NULLIF(field_goal_pct, '')), 1), 0) AS avg_fg_pct,
                COALESCE(ROUND(AVG(NULLIF(turnovers, '')), 1), 0) AS avg_turnovers
            FROM Raw_Teams_data
            WHERE season >= 2017 AND season <= 2026
              AND season_type = 2
              AND NOT (team_score = 0 AND opponent_team_score = 0)
            GROUP BY season, LOWER(TRIM(team_home_away))
            ORDER BY season, LOWER(TRIM(team_home_away))
        ");
        echo json_encode($stmt->fetchAll(PDO::FETCH_ASSOC));
    }
    elseif ($endpoint === 'beeswarm' || $endpoint === 'teams') {
        $stmt = $pdo->query("
            SELECT
                r.team_short_display_name AS team_location,
                ROUND(100 * AVG(CASE WHEN LOWER(TRIM(r.team_home_away)) = 'home' THEN CASE WHEN r.team_score > r.opponent_team_score THEN 1 ELSE 0 END END), 1) AS home_win_pct,
                ROUND(100 * AVG(CASE WHEN LOWER(TRIM(r.team_home_away)) = 'away' THEN CASE WHEN r.team_score > r.opponent_team_score THEN 1 ELSE 0 END END), 1) AS away_win_pct,
                COALESCE(ROUND(100 * AVG(CASE WHEN r.team_score > r.opponent_team_score THEN 1 ELSE 0 END), 1), 0) AS overall_win_pct,
                SUM(LOWER(TRIM(r.team_home_away)) = 'home') AS home_games,
                SUM(LOWER(TRIM(r.team_home_away)) = 'away') AS away_games,
                COUNT(*) AS total_games,
                ROUND(100 * (AVG(CASE WHEN LOWER(TRIM(r.team_home_away)) = 'home' THEN CASE WHEN r.team_score > r.opponent_team_score THEN 1 ELSE 0 END END) - AVG(CASE WHEN LOWER(TRIM(r.team_home_away)) = 'away' THEN CASE WHEN r.team_score > r.opponent_team_score THEN 1 ELSE 0 END END)), 1) AS home_advantage,
                COALESCE(ROUND(AVG(CASE WHEN LOWER(TRIM(r.team_home_away)) = 'home' THEN CAST(r.team_score AS DECIMAL(10, 2)) - CAST(r.opponent_team_score AS DECIMAL(10, 2)) END), 1), 0) AS avg_home_margin,
                COALESCE(ROUND(AVG(CASE WHEN LOWER(TRIM(r.team_home_away)) = 'away' THEN CAST(r.team_score AS DECIMAL(10, 2)) - CAST(r.opponent_team_score AS DECIMAL(10, 2)) END), 1), 0) AS avg_away_margin,
                COALESCE(ROUND(AVG(NULLIF(r.field_goal_pct, '')), 1), 0) AS avg_fg_pct,
                MAX(r.team_color) AS team_color
            FROM Raw_Teams_data r
            WHERE r.season >= 2017 AND r.season <= 2026
              AND r.season_type = 2
              AND NOT (r.team_score = 0 AND r.opponent_team_score = 0)
            GROUP BY r.team_short_display_name
            HAVING home_games >= 20 AND away_games >= 20
            ORDER BY home_advantage
        ");
        echo json_encode($stmt->fetchAll(PDO::FETCH_ASSOC));
    }
    elseif ($endpoint === 'rest' || $endpoint === 'restvenue' || $endpoint === 'rest-detail') {
        // Compute rest only between consecutive games for the same team within the same season
        $stmt = $pdo->query("
            SELECT
                season,
                team_uid,
                DATE(game_date) AS game_date,
                team_score,
                opponent_team_score,
                field_goal_pct,
                turnovers,
                LOWER(TRIM(team_home_away)) AS team_home_away
            FROM Raw_Teams_data
            WHERE season >= 2017 AND season <= 2026
              AND season_type = 2
              AND NOT (team_score = 0 AND opponent_team_score = 0)
            ORDER BY team_uid ASC, game_date ASC
        ");

        $emptyBucket = ['games' => 0, 'wins' => 0, 'margin' => 0.0, 'fg' => 0.0, 'to' => 0.0];
        $rest_stats = [
            'Consecutive day' => $emptyBucket,
            '1 day off'       => $emptyBucket,
            '2+ days off'     => $emptyBucket,
        ];
        $detail_stats = [
            '0 days (Back-to-back)' => $emptyBucket,
            '1 day off'             => $emptyBucket,
            '2-3 days off'          => $emptyBucket,
            '4+ days off'           => $emptyBucket,
        ];
        $venue_stats = [
            'home' => [
                'Consecutive day' => ['games' => 0, 'wins' => 0, 'margin' => 0.0],
                '1 day off'       => ['games' => 0, 'wins' => 0, 'margin' => 0.0],
                '2+ days off'     => ['games' => 0, 'wins' => 0, 'margin' => 0.0],
            ],
            'away' => [
                'Consecutive day' => ['games' => 0, 'wins' => 0, 'margin' => 0.0],
                '1 day off'       => ['games' => 0, 'wins' => 0, 'margin' => 0.0],
                '2+ days off'     => ['games' => 0, 'wins' => 0, 'margin' => 0.0],
            ],
        ];

        $prev_team = '';
        $prev_season = null;
        $prev_date = '';

        while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
            $curr_team = $row['team_uid'];
            $curr_season = (int)$row['season'];
            $curr_date = $row['game_date'];

            $curr_ts = $curr_date ? strtotime($curr_date) : false;
            $prev_ts = $prev_date ? strtotime($prev_date) : false;

            if ($curr_team === $prev_team && $curr_season === $prev_season && $curr_ts !== false && $prev_ts !== false) {
                $days_diff = (int)round(($curr_ts - $prev_ts) / 86400);
                if ($days_diff >= 0) {
                    if ($days_diff <= 1) {
                        $cat = 'Consecutive day';
                        $detailCat = '0 days (Back-to-back)';
                    } elseif ($days_diff === 2) {
                        $cat = '1 day off';
                        $detailCat = '1 day off';
                    } elseif ($days_diff <= 4) {
                        $cat = '2+ days off';
                        $detailCat = '2-3 days off';
                    } else {
                        $cat = '2+ days off';
                        $detailCat = '4+ days off';
                    }

                    $win = ((float)$row['team_score'] > (float)$row['opponent_team_score']) ? 1 : 0;
                    $margin = (float)$row['team_score'] - (float)$row['opponent_team_score'];
                    $fg = (float)$row['field_goal_pct'];
                    $to = (float)$row['turnovers'];
                    $loc = $row['team_home_away'];

                    $rest_stats[$cat]['games']++;
                    $rest_stats[$cat]['wins'] += $win;
                    $rest_stats[$cat]['margin'] += $margin;
                    $rest_stats[$cat]['fg'] += $fg;
                    $rest_stats[$cat]['to'] += $to;

                    $detail_stats[$detailCat]['games']++;
                    $detail_stats[$detailCat]['wins'] += $win;
                    $detail_stats[$detailCat]['margin'] += $margin;
                    $detail_stats[$detailCat]['fg'] += $fg;
                    $detail_stats[$detailCat]['to'] += $to;

                    if (isset($venue_stats[$loc])) {
                        $venue_stats[$loc][$cat]['games']++;
                        $venue_stats[$loc][$cat]['wins'] += $win;
                        $venue_stats[$loc][$cat]['margin'] += $margin;
                    }
                }
            }

            $prev_team = $curr_team;
            $prev_season = $curr_season;
            $prev_date = $curr_date;
        }

        $response = [];
        $order = ['Consecutive day', '1 day off', '2+ days off'];

        if ($endpoint === 'rest') {
            foreach ($order as $cat) {
                $response[] = formatRestBucket($cat, $rest_stats[$cat]);
            }
        } elseif ($endpoint === 'rest-detail') {
            foreach (array_keys($detail_stats) as $cat) {
                $response[] = formatRestBucket($cat, $detail_stats[$cat]);
            }
        } else {
            foreach (['home', 'away'] as $loc) {
                foreach ($order as $cat) {
                    $d = $venue_stats[$loc][$cat];
                    $g = $d['games'];
                    $response[] = [
                        'team_home_away' => $loc,
                        'rest_group' => $cat,
                        'games' => $g,
                        'win_pct' => $g > 0 ? round(($d['wins'] / $g) * 100, 1) : 0,
                        'avg_margin' => $g > 0 ? round($d['margin'] / $g, 1) : 0,
                    ];
                }
            }
        }

        echo json_encode($response);
    }
    elseif ($endpoint === 'home-tables') {
        $filters = "
            FROM Raw_Teams_data
            WHERE season >= 2017 AND season <= 2026
              AND season_type = 2
              AND NOT (team_score = 0 AND opponent_team_score = 0)
        ";

        $overall = $pdo->query("
            SELECT LOWER(TRIM(team_home_away)) AS team_home_away,
                   COUNT(*) AS total_games,
                   ROUND(100 * AVG(CASE WHEN team_score > opponent_team_score THEN 1 ELSE 0 END), 1) AS win_rate_pct,
                   ROUND(AVG(team_score - opponent_team_score), 1) AS avg_scoring_margin
            $filters
            GROUP BY LOWER(TRIM(team_home_away))
            ORDER BY LOWER(TRIM(team_home_away))
        ")->fetchAll(PDO::FETCH_ASSOC);

        $bySeason = $pdo->query("
            SELECT season,
                   COALESCE(ROUND(100 * AVG(CASE WHEN team_score > opponent_team_score THEN 1 ELSE 0 END), 1), 0) AS home_win_pct,
                   COALESCE(ROUND(AVG(CAST(team_score AS DECIMAL(10, 2)) - CAST(opponent_team_score AS DECIMAL(10, 2))), 1), 0) AS avg_home_margin
            $filters AND LOWER(TRIM(team_home_away)) = 'home'
            GROUP BY season
            ORDER BY season
        ")->fetchAll(PDO::FETCH_ASSOC);

        $byTeam = $pdo->query("
            SELECT team_short_display_name,
                   SUM(CASE WHEN LOWER(TRIM(team_home_away)) = 'home' THEN 1 ELSE 0 END) AS home_games,
                   SUM(CASE WHEN LOWER(TRIM(team_home_away)) = 'away' THEN 1 ELSE 0 END) AS away_games,
                   ROUND(100 * AVG(CASE WHEN LOWER(TRIM(team_home_away)) = 'home' THEN
                       CASE WHEN team_score > opponent_team_score THEN 1 ELSE 0 END END), 1) AS home_win_pct,
                   ROUND(100 * AVG(CASE WHEN LOWER(TRIM(team_home_away)) = 'away' THEN
                       CASE WHEN team_score > opponent_team_score THEN 1 ELSE 0 END END), 1) AS away_win_pct,
                   ROUND(100 * (AVG(CASE WHEN LOWER(TRIM(team_home_away)) = 'home' THEN
                       CASE WHEN team_score > opponent_team_score THEN 1 ELSE 0 END END) -
                       AVG(CASE WHEN LOWER(TRIM(team_home_away)) = 'away' THEN
                       CASE WHEN team_score > opponent_team_score THEN 1 ELSE 0 END END)), 1) AS pct_diff
            $filters
            GROUP BY team_short_display_name
            HAVING home_games >= 20 AND away_games >= 20
            ORDER BY pct_diff DESC
        ")->fetchAll(PDO::FETCH_ASSOC);

        echo json_encode([
            'overall' => $overall,
            'by_season' => $bySeason,
            'by_team' => $byTeam,
        ]);
    } else {
        echo json_encode(['error' => 'Invalid endpoint']);
    }

} catch (Exception $e) {
    http_response_code(500);
    echo json_encode([
        'error' => 'Backend Execution Failed',
        'detail' => $e->getMessage(),
    ]);
}
?>
