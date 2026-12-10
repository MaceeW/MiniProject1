(function (global) {
  const tier3Labels = new Map([
    ['0 days (Back-to-back)', 'Consecutive day'],
    ['1 day off', '1 day off'],
    ['2+ days off', '2+ days off'],
  ]);
  const tier4Labels = new Map([
    ['0 days', '0 days (Back-to-back)'],
    ['1 day', '1 day off'],
    ['2-3 days', '2-3 days off'],
    ['4+ days', '4+ days off'],
  ]);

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
    };
  }

  function addGame(bucket, row) {
    bucket.games++;
    bucket.wins += row.score > row.opponentScore ? 1 : 0;
    bucket.margin += row.score - row.opponentScore;
    bucket.fg += row.fgPct;
    bucket.turnovers += row.turnovers;
    bucket.points += row.score;
    bucket.opponentPoints += row.opponentScore;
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

  function isUsable(row) {
    return row.season >= 2017
      && row.season <= 2026
      && !(row.score === 0 && row.opponentScore === 0);
  }

  function calculate(games, teamRows, colorRows) {
    const seasons = new Map();
    const teams = new Map();
    const rest = new Map([...tier3Labels.values()].map(label => [label, emptyBucket()]));
    const detail = new Map([...tier4Labels.values()].map(label => [label, emptyBucket()]));
    const venue = new Map();

    for (const homeAway of ['home', 'away']) {
      venue.set(homeAway, new Map([...tier3Labels.values()].map(label => [label, emptyBucket()])));
    }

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
        }
        addGame(seasons.get(key), row);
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

      const tier3 = tier3Labels.get(row.restTier3.trim());
      if (tier3) {
        addGame(rest.get(tier3), row);
        const byVenue = venue.get(row.homeAway);
        if (byVenue) addGame(byVenue.get(tier3), row);
      }
      const tier4 = tier4Labels.get(row.restTier4.trim());
      if (tier4) addGame(detail.get(tier4), row);
    }

    const teamNames = new Map(teamRows.map(row => [row.team_id, row.team_name]));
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
      if (!teamNames.has(id) || !teamColors.has(id) || stats.home_games < 20 || stats.away_games < 20) continue;
      const homePct = (stats.home_wins / stats.home_games) * 100;
      const awayPct = (stats.away_wins / stats.away_games) * 100;
      teamResults.push({
        team_location: teamNames.get(id),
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
      const { wins, margin, fg, turnovers, points, opponentPoints, ...row } = stats;
      return {
        ...row,
        win_pct: round1((wins / stats.games) * 100),
        avg_margin: round1(margin / stats.games),
        avg_pts: round1(points / stats.games),
        opp_pts: round1(opponentPoints / stats.games),
        avg_fg_pct: round1(fg / stats.games),
        avg_turnovers: round1(turnovers / stats.games),
      };
    }).sort((a, b) => a.season - b.season || a.team_home_away.localeCompare(b.team_home_away));

    const restVenue = [];
    for (const homeAway of ['home', 'away']) {
      for (const label of tier3Labels.values()) {
        const stats = venue.get(homeAway).get(label);
        restVenue.push({
          team_home_away: homeAway,
          rest_group: label,
          games: stats.games,
          win_pct: stats.games ? round1((stats.wins / stats.games) * 100) : 0,
          avg_margin: stats.games ? round1(stats.margin / stats.games) : 0,
        });
      }
    }

    return {
      seasons: seasonResults,
      teams: teamResults.sort((a, b) => a.home_advantage - b.home_advantage),
      rest: [...tier3Labels.values()].map(label => formatRestBucket(label, rest.get(label))),
      restDetail: [...tier4Labels.values()].map(label => formatRestBucket(label, detail.get(label))),
      restVenue,
    };
  }

  async function load() {
    const [gameRows, teamRows, colorRows] = await Promise.all([
      loadCsv('cleaned_team_box.csv', [
        'season', 'team_id', 'team_name', 'home_away', 'team_score',
        'opponent_score', 'fg_pct', 'turnovers', 'rest_tier_3', 'rest_tier_4',
      ]),
      loadCsv('cleaned_teams.csv', ['team_id', 'team_name']),
      loadCsv('colors.csv', ['team_id', 'primary_color_hex']),
    ]);

    const games = gameRows.map((row, index) => ({
      season: number(row.season, 'season', 'cleaned_team_box.csv', index + 2),
      teamId: row.team_id,
      teamName: row.team_name,
      homeAway: row.home_away.trim().toLowerCase(),
      score: number(row.team_score, 'team_score', 'cleaned_team_box.csv', index + 2),
      opponentScore: number(row.opponent_score, 'opponent_score', 'cleaned_team_box.csv', index + 2),
      fgPct: number(row.fg_pct, 'fg_pct', 'cleaned_team_box.csv', index + 2),
      turnovers: number(row.turnovers, 'turnovers', 'cleaned_team_box.csv', index + 2),
      restTier3: row.rest_tier_3,
      restTier4: row.rest_tier_4,
    }));

    return calculate(games, teamRows, colorRows);
  }

  global.CourtEdgeData = { load };
})(window);
