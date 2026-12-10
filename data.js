(function (global) {
  const tier3Labels = new Map([
    ['0 days (Back-to-back)', 'Consecutive day'],
    ['1 day off', '1 day off'],
    ['2+ days off', '2+ days off'],
  ]);
  const tier3Ranks = new Map([
    ['Consecutive day', 0],
    ['1 day off', 1],
    ['2+ days off', 2],
  ]);
  const tier4Labels = new Map([
    ['0 days', '0 days (Back-to-back)'],
    ['1 day', '1 day off'],
    ['2-3 days', '2-3 days off'],
    ['4+ days', '4+ days off'],
  ]);
  const diffOrder = [
    'Home rested vs. Away B2B',
    'Home 2+d vs. Away 1d',
    'Even rest',
    'Away 2+d vs. Home 1d',
    'Away rested vs. Home B2B',
  ];

  function round1(value) {
    return Math.sign(value) * Math.round(Math.abs(value) * 10) / 10;
  }

  function number(value, field, file, rowNumber) {
    if (value == null || value.trim() === '') return 0;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      throw new Error(`${file}, row ${rowNumber}: invalid number in ${field}`);
    }
    return parsed;
  }

  async function loadCsv(file, requiredColumns) {
    const rows = await d3.csv(file);
    const missing = requiredColumns.filter(column => !rows.columns.includes(column));
    if (missing.length) {
      throw new Error(`${file} is missing required columns: ${missing.join(', ')}`);
    }
    return rows;
  }

  function emptyBucket() {
    return {
      games: 0,
      wins: 0,
      margin: 0,
      fg: 0,
      turnovers: 0,
      points: 0,
      opponentPoints: 0,
      fga: 0,
      fgaGames: 0,
      blowouts15: 0,
    };
  }

  function emptyDistBucket() {
    return {
      margins: [],
      pts: [],
      fgs: [],
      tos: [],
    };
  }

  function addGame(bucket, row, distBucket) {
    const margin = row.score - row.opponentScore;
    bucket.games++;
    bucket.wins += row.score > row.opponentScore ? 1 : 0;
    bucket.margin += margin;
    bucket.fg += row.fgPct;
    bucket.turnovers += row.turnovers;
    bucket.points += row.score;
    bucket.opponentPoints += row.opponentScore;
    if (row.fga > 0) {
      bucket.fga += row.fga;
      bucket.fgaGames++;
    }
    if (margin >= 15) {
      bucket.blowouts15++;
    }
    if (distBucket) {
      distBucket.margins.push(margin);
      distBucket.pts.push(row.score);
      distBucket.fgs.push(row.fgPct);
      distBucket.tos.push(row.turnovers);
    }
  }

  function quantileSorted(sorted, p) {
    if (!sorted.length) return 0;
    const idx = (sorted.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return round1(sorted[lo]);
    const frac = idx - lo;
    return round1(sorted[lo] * (1 - frac) + sorted[hi] * frac);
  }

  function summarizeValues(arr) {
    if (!arr.length) return { p10: 0, q1: 0, med: 0, q3: 0, p90: 0 };
    const sorted = arr.slice().sort((a, b) => a - b);
    return {
      p10: quantileSorted(sorted, 0.1),
      q1: quantileSorted(sorted, 0.25),
      med: quantileSorted(sorted, 0.5),
      q3: quantileSorted(sorted, 0.75),
      p90: quantileSorted(sorted, 0.9),
    };
  }

  function summarizeDistBucket(distBucket) {
    return {
      margin: summarizeValues(distBucket.margins),
      pts: summarizeValues(distBucket.pts),
      fg_pct: summarizeValues(distBucket.fgs),
      turnovers: summarizeValues(distBucket.tos),
    };
  }

  function formatRestBucket(label, stats) {
    const games = stats.games;
    return {
      rest_group: label,
      games,
      win_pct: games ? round1((stats.wins / games) * 100) : 0,
      avg_margin: games ? round1(stats.margin / games) : 0,
      avg_fg_pct: games ? round1(stats.fg / games) : 0,
      avg_turnovers: games ? round1(stats.turnovers / games) : 0,
    };
  }

  function emptyRestContainer() {
    const rest = new Map([...tier3Labels.values()].map(label => [label, emptyBucket()]));
    const detail = new Map([...tier4Labels.values()].map(label => [label, emptyBucket()]));
    const venue = new Map();
    for (const homeAway of ['home', 'away']) {
      venue.set(homeAway, new Map([...tier3Labels.values()].map(label => [label, emptyBucket()])));
    }
    const diff = new Map(diffOrder.map(label => [label, {
      games: 0,
      homeWins: 0,
      homeMargin: 0,
      homeFg: 0,
      awayFg: 0,
    }]));
    return { rest, detail, venue, diff };
  }

  function formatRestContainer(container) {
    const restVenue = [];
    for (const homeAway of ['home', 'away']) {
      for (const label of tier3Labels.values()) {
        const stats = container.venue.get(homeAway).get(label);
        restVenue.push({
          team_home_away: homeAway,
          rest_group: label,
          games: stats.games,
          win_pct: stats.games ? round1((stats.wins / stats.games) * 100) : 0,
          avg_margin: stats.games ? round1(stats.margin / stats.games) : 0,
        });
      }
    }

    const restDiff = diffOrder.map(label => {
      const d = container.diff.get(label);
      return {
        diff_group: label,
        games: d.games,
        home_win_pct: d.games ? round1((d.homeWins / d.games) * 100) : 0,
        avg_home_margin: d.games ? round1(d.homeMargin / d.games) : 0,
        home_fg_pct: d.games ? round1(d.homeFg / d.games) : 0,
        away_fg_pct: d.games ? round1(d.awayFg / d.games) : 0,
      };
    });

    return {
      rest: [...tier3Labels.values()].map(label => formatRestBucket(label, container.rest.get(label))),
      restDetail: [...tier4Labels.values()].map(label => formatRestBucket(label, container.detail.get(label))),
      restVenue,
      restDiff,
    };
  }

  function isUsable(row) {
    return row.season >= 2017
      && row.season <= 2026
      && !(row.score === 0 && row.opponentScore === 0);
  }

  function classifyRestDiff(homeRank, awayRank) {
    if (homeRank > 0 && awayRank === 0) return 'Home rested vs. Away B2B';
    if (homeRank === 2 && awayRank === 1) return 'Home 2+d vs. Away 1d';
    if (homeRank === awayRank) return 'Even rest';
    if (awayRank === 2 && homeRank === 1) return 'Away 2+d vs. Home 1d';
    return 'Away rested vs. Home B2B';
  }

  function calculate(games, teamRows, colorRows) {
    const seasons = new Map();
    const seasonDists = new Map();
    const overallDists = {
      home: emptyDistBucket(),
      away: emptyDistBucket(),
    };
    const teams = new Map();
    const restContainers = new Map([['all', emptyRestContainer()]]);
    const gamePairs = new Map();

    const getRestContainer = key => {
      if (!restContainers.has(key)) {
        restContainers.set(key, emptyRestContainer());
      }
      return restContainers.get(key);
    };

    for (const row of games) {
      if (!isUsable(row)) continue;

      if (row.homeAway === 'home' || row.homeAway === 'away') {
        const key = `${row.season}|${row.homeAway}`;
        if (!seasons.has(key)) {
          seasons.set(key, {
            season: row.season,
            team_home_away: row.homeAway,
            ...emptyBucket(),
          });
          seasonDists.set(key, emptyDistBucket());
        }
        addGame(seasons.get(key), row, seasonDists.get(key));
        const oDist = overallDists[row.homeAway];
        oDist.margins.push(row.score - row.opponentScore);
        oDist.pts.push(row.score);
        oDist.fgs.push(row.fgPct);
        oDist.tos.push(row.turnovers);

        if (row.gameId) {
          const pairKey = `${row.season}|${row.gameId}`;
          if (!gamePairs.has(pairKey)) {
            gamePairs.set(pairKey, { season: row.season, home: null, away: null });
          }
          gamePairs.get(pairKey)[row.homeAway] = row;
        }
      }

      if (row.teamId) {
        if (!teams.has(row.teamId)) {
          teams.set(row.teamId, {
            team_name: row.teamName,
            home_games: 0,
            away_games: 0,
            home_wins: 0,
            away_wins: 0,
            home_margin: 0,
            away_margin: 0,
            total_games: 0,
            wins: 0,
            fg: 0,
          });
        }
        const stats = teams.get(row.teamId);
        const win = row.score > row.opponentScore ? 1 : 0;
        const margin = row.score - row.opponentScore;
        stats.total_games++;
        stats.wins += win;
        stats.fg += row.fgPct;
        if (row.homeAway === 'home' || row.homeAway === 'away') {
          const side = row.homeAway;
          stats[`${side}_games`]++;
          stats[`${side}_wins`] += win;
          stats[`${side}_margin`] += margin;
        }
      }

      const seasonKey = String(row.season);
      const targets = [restContainers.get('all'), getRestContainer(seasonKey)];

      const tier3 = tier3Labels.get(row.restTier3.trim());
      if (tier3) {
        for (const c of targets) {
          addGame(c.rest.get(tier3), row);
          const byVenue = c.venue.get(row.homeAway);
          if (byVenue) addGame(byVenue.get(tier3), row);
        }
      }
      const tier4 = tier4Labels.get(row.restTier4.trim());
      if (tier4) {
        for (const c of targets) {
          addGame(c.detail.get(tier4), row);
        }
      }
    }

    for (const pair of gamePairs.values()) {
      if (!pair.home || !pair.away) continue;
      const homeLabel = tier3Labels.get(pair.home.restTier3.trim());
      const awayLabel = tier3Labels.get(pair.away.restTier3.trim());
      if (!homeLabel || !awayLabel) continue;
      const homeRank = tier3Ranks.get(homeLabel);
      const awayRank = tier3Ranks.get(awayLabel);
      const diffLabel = classifyRestDiff(homeRank, awayRank);
      const homeWin = pair.home.score > pair.home.opponentScore ? 1 : 0;
      const homeMargin = pair.home.score - pair.home.opponentScore;

      for (const c of [restContainers.get('all'), getRestContainer(String(pair.season))]) {
        const bucket = c.diff.get(diffLabel);
        bucket.games++;
        bucket.homeWins += homeWin;
        bucket.homeMargin += homeMargin;
        bucket.homeFg += pair.home.fgPct;
        bucket.awayFg += pair.away.fgPct;
      }
    }

    const teamInfo = new Map(teamRows.map(row => [row.team_id, {
      name: row.team_name,
      conference: (row.conference_short_name || row.conference_name || 'Other').trim(),
      conference_name: (row.conference_name || row.conference_short_name || 'Other').trim(),
    }]));

    const teamColors = new Map();
    for (const row of colorRows) {
      if (!/^#[0-9a-f]{6}$/i.test(row.primary_color_hex)) {
        throw new Error(`Invalid primary color in colors.csv for team ID ${row.team_id}`);
      }
      if (teamColors.has(row.team_id)) {
        throw new Error(`Duplicate team ID in colors.csv: ${row.team_id}`);
      }
      teamColors.set(row.team_id, row.primary_color_hex);
    }

    const teamResults = [];
    for (const [id, stats] of teams) {
      if (!teamInfo.has(id) || !teamColors.has(id) || stats.home_games < 20 || stats.away_games < 20) continue;
      const info = teamInfo.get(id);
      const homePct = (stats.home_wins / stats.home_games) * 100;
      const awayPct = (stats.away_wins / stats.away_games) * 100;
      teamResults.push({
        team_location: info.name,
        conference: info.conference,
        conference_name: info.conference_name,
        home_win_pct: round1(homePct),
        away_win_pct: round1(awayPct),
        overall_win_pct: round1((stats.wins / stats.total_games) * 100),
        home_games: stats.home_games,
        away_games: stats.away_games,
        total_games: stats.total_games,
        home_advantage: round1(homePct - awayPct),
        avg_home_margin: round1(stats.home_margin / stats.home_games),
        avg_away_margin: round1(stats.away_margin / stats.away_games),
        avg_fg_pct: round1(stats.fg / stats.total_games),
        team_color: teamColors.get(id),
      });
    }

    const seasonResults = [...seasons.values()].map(stats => {
      const { wins, margin, fg, turnovers, points, opponentPoints, fga, fgaGames, blowouts15, ...row } = stats;
      const distKey = `${row.season}|${row.team_home_away}`;
      return {
        ...row,
        win_pct: round1((wins / stats.games) * 100),
        avg_margin: round1(margin / stats.games),
        avg_pts: round1(points / stats.games),
        opp_pts: round1(opponentPoints / stats.games),
        avg_combined_pts: round1((points + opponentPoints) / stats.games),
        avg_fga: fgaGames ? round1(fga / fgaGames) : 0,
        blowout_15_pct: stats.games ? round1((blowouts15 / stats.games) * 100) : 0,
        avg_fg_pct: round1(fg / stats.games),
        avg_turnovers: round1(turnovers / stats.games),
        dist: summarizeDistBucket(seasonDists.get(distKey)),
      };
    }).sort((a, b) => a.season - b.season || a.team_home_away.localeCompare(b.team_home_away));

    const overallDist = {
      home: summarizeDistBucket(overallDists.home),
      away: summarizeDistBucket(overallDists.away),
    };

    const restBySeason = {};
    for (const [key, container] of restContainers.entries()) {
      restBySeason[key] = formatRestContainer(container);
    }

    const allRest = restBySeason.all;

    return {
      seasons: seasonResults,
      overallDist,
      teams: teamResults.sort((a, b) => a.home_advantage - b.home_advantage),
      rest: allRest.rest,
      restDetail: allRest.restDetail,
      restVenue: allRest.restVenue,
      restDiff: allRest.restDiff,
      restBySeason,
    };
  }

  async function load() {
    const [gameRows, teamRows, colorRows] = await Promise.all([
      loadCsv('cleaned_team_box.csv', [
        'game_id', 'season', 'team_id', 'team_name', 'home_away', 'team_score',
        'opponent_score', 'field_goals_attempted', 'fg_pct', 'turnovers', 'rest_tier_3', 'rest_tier_4',
      ]),
      loadCsv('cleaned_teams.csv', ['team_id', 'team_name', 'conference_name', 'conference_short_name']),
      loadCsv('colors.csv', ['team_id', 'primary_color_hex']),
    ]);

    const games = gameRows.map((row, index) => ({
      gameId: row.game_id ? row.game_id.trim() : '',
      season: number(row.season, 'season', 'cleaned_team_box.csv', index + 2),
      teamId: row.team_id,
      teamName: row.team_name,
      homeAway: row.home_away.trim().toLowerCase(),
      score: number(row.team_score, 'team_score', 'cleaned_team_box.csv', index + 2),
      opponentScore: number(row.opponent_score, 'opponent_score', 'cleaned_team_box.csv', index + 2),
      fga: number(row.field_goals_attempted, 'field_goals_attempted', 'cleaned_team_box.csv', index + 2),
      fgPct: number(row.fg_pct, 'fg_pct', 'cleaned_team_box.csv', index + 2),
      turnovers: number(row.turnovers, 'turnovers', 'cleaned_team_box.csv', index + 2),
      restTier3: row.rest_tier_3,
      restTier4: row.rest_tier_4,
    }));

    return calculate(games, teamRows, colorRows);
  }

  global.CourtEdgeData = { load };
})(window);
