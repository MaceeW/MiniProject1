(function (global) {
  const tier3Labels = new Map([
    ['0 days (Back-to-back)', 'Consecutive day'],
    ['1 day off', '1 day off'],
    ['2+ days off', '2+ days off'],
  ]);
  const tier3Rank = new Map([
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

  function round1(value) {
    return Math.sign(value) * Math.round(Math.abs(value) * 10) / 10;
  }

  function round2(value) {
    return Math.sign(value) * Math.round(Math.abs(value) * 100) / 100;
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
    bucket.fga += row.fga;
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

  function summarizeDistribution(values) {
    if (!values.length) {
      return { n: 0, mean: 0, p10: 0, q25: 0, median: 0, q75: 0, p90: 0, sd: 0, ci95: 0 };
    }
    const sorted = Float64Array.from(values).sort();
    const n = sorted.length;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += sorted[i];
    const mean = sum / n;
    let sq = 0;
    for (let i = 0; i < n; i++) {
      const d = sorted[i] - mean;
      sq += d * d;
    }
    const sd = n > 1 ? Math.sqrt(sq / (n - 1)) : 0;
    const ci95 = n > 0 ? 1.96 * (sd / Math.sqrt(n)) : 0;
    const q = p => {
      const idx = (n - 1) * p;
      const lo = Math.floor(idx);
      const hi = Math.ceil(idx);
      if (lo === hi) return sorted[lo];
      return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
    };
    return {
      n,
      mean: round1(mean),
      p10: round1(q(0.1)),
      q25: round1(q(0.25)),
      median: round1(q(0.5)),
      q75: round1(q(0.75)),
      p90: round1(q(0.9)),
      sd: round1(sd),
      ci95: round2(ci95),
    };
  }

  function createRestAccumulator() {
    const rest = new Map([...tier3Labels.values()].map(label => [label, emptyBucket()]));
    const detail = new Map([...tier4Labels.values()].map(label => [label, emptyBucket()]));
    const venue = new Map([
      ['home', new Map([...tier3Labels.values()].map(label => [label, emptyBucket()]))],
      ['away', new Map([...tier3Labels.values()].map(label => [label, emptyBucket()]))],
    ]);
    return { rest, detail, venue };
  }

  function finalizeRestAccumulator(acc) {
    const rest = [...tier3Labels.values()].map(label => formatRestBucket(label, acc.rest.get(label)));
    const restDetail = [...tier4Labels.values()].map(label => formatRestBucket(label, acc.detail.get(label)));
    const restVenue = [];
    for (const homeAway of ['home', 'away']) {
      for (const label of tier3Labels.values()) {
        const stats = acc.venue.get(homeAway).get(label);
        restVenue.push({
          team_home_away: homeAway,
          rest_group: label,
          games: stats.games,
          win_pct: stats.games ? round1((stats.wins / stats.games) * 100) : 0,
          avg_margin: stats.games ? round1(stats.margin / stats.games) : 0,
        });
      }
    }
    return { rest, restDetail, restVenue };
  }

  const MATCHUP_ORDER = [
    { key: 'home_rested_vs_away_b2b', label: 'Home rested vs. Away back-to-back', sub: 'Home 1+ days off · Away 0 days', tone: 'accent' },
    { key: 'home_2plus_vs_away_1', label: 'Home 2+ days vs. Away 1 day', sub: 'Moderate rest advantage at home', tone: 'accent-soft' },
    { key: 'even_2plus', label: 'Even rest (Both 2+ days off)', sub: 'Baseline venue edge without fatigue', tone: 'neutral' },
    { key: 'even_1day', label: 'Even rest (Both 1 day off)', sub: 'Normal conference turnaround', tone: 'neutral' },
    { key: 'even_b2b', label: 'Even rest (Both consecutive day)', sub: 'Tournament & pod back-to-backs', tone: 'muted' },
    { key: 'away_slight_edge', label: 'Home 1 day vs. Away 2+ days', sub: 'Visitor has extra recovery day', tone: 'secondary' },
    { key: 'home_b2b_vs_away_rested', label: 'Home back-to-back vs. Away rested', sub: 'Home 0 days · Away 1+ days off', tone: 'secondary' },
  ];

  function classifyMatchup(homeTier, awayTier) {
    const hr = tier3Rank.get(homeTier);
    const ar = tier3Rank.get(awayTier);
    if (hr === undefined || ar === undefined) return null;
    if (hr >= 1 && ar === 0) return 'home_rested_vs_away_b2b';
    if (hr === 2 && ar === 1) return 'home_2plus_vs_away_1';
    if (hr === 2 && ar === 2) return 'even_2plus';
    if (hr === 1 && ar === 1) return 'even_1day';
    if (hr === 0 && ar === 0) return 'even_b2b';
    if (hr === 1 && ar === 2) return 'away_slight_edge';
    if (hr === 0 && ar >= 1) return 'home_b2b_vs_away_rested';
    return null;
  }

  function createMatchupAccumulator() {
    const groups = new Map(MATCHUP_ORDER.map(m => [m.key, { ...m, games: 0, homeWins: 0, homeMargin: 0 }]));
    const matrix = new Map();
    for (const hLabel of tier3Labels.values()) {
      for (const aLabel of tier3Labels.values()) {
        matrix.set(`${hLabel}|${aLabel}`, { homeRest: hLabel, awayRest: aLabel, games: 0, homeWins: 0, homeMargin: 0 });
      }
    }
    return { groups, matrix };
  }

  function finalizeMatchupAccumulator(acc) {
    const restMatchups = MATCHUP_ORDER.map(m => {
      const g = acc.groups.get(m.key);
      return {
        key: g.key,
        label: g.label,
        sub: g.sub,
        tone: g.tone,
        games: g.games,
        home_win_pct: g.games ? round1((g.homeWins / g.games) * 100) : 0,
        home_avg_margin: g.games ? round1(g.homeMargin / g.games) : 0,
      };
    });
    const restMatrix = [...acc.matrix.values()].map(cell => ({
      homeRest: cell.homeRest,
      awayRest: cell.awayRest,
      games: cell.games,
      home_win_pct: cell.games ? round1((cell.homeWins / cell.games) * 100) : 0,
      home_avg_margin: cell.games ? round1(cell.homeMargin / cell.games) : 0,
    }));
    return { restMatchups, restMatrix };
  }

  function isUsable(row) {
    return row.season >= 2017
      && row.season <= 2026
      && !(row.score === 0 && row.opponentScore === 0);
  }

  function emptyDistBucket() {
    return {
      home: { margin: [], pts: [], fg_pct: [], turnovers: [] },
      away: { margin: [], pts: [], fg_pct: [], turnovers: [] },
    };
  }

  function calculate(games, teamRows, colorRows) {
    const seasons = new Map();
    const teams = new Map();
    const restAccBySeason = new Map([['all', createRestAccumulator()]]);
    const matchupAccBySeason = new Map([['all', createMatchupAccumulator()]]);
    const distRawBySeason = new Map([['all', emptyDistBucket()]]);
    const gamesById = new Map();

    for (const row of games) {
      if (!isUsable(row)) continue;
      const sKey = String(row.season);
      if (!restAccBySeason.has(sKey)) restAccBySeason.set(sKey, createRestAccumulator());
      if (!matchupAccBySeason.has(sKey)) matchupAccBySeason.set(sKey, createMatchupAccumulator());
      if (!distRawBySeason.has(sKey)) distRawBySeason.set(sKey, emptyDistBucket());

      if (row.gameId) {
        if (!gamesById.has(row.gameId)) gamesById.set(row.gameId, []);
        gamesById.get(row.gameId).push(row);
      }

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

        const margin = row.score - row.opponentScore;
        for (const bucketKey of ['all', sKey]) {
          const d = distRawBySeason.get(bucketKey)[row.homeAway];
          d.margin.push(margin);
          d.pts.push(row.score);
          if (row.fgPct > 0) d.fg_pct.push(row.fgPct);
          d.turnovers.push(row.turnovers);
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

      const tier3 = tier3Labels.get(row.restTier3.trim());
      if (tier3) {
        for (const bucketKey of ['all', sKey]) {
          const acc = restAccBySeason.get(bucketKey);
          addGame(acc.rest.get(tier3), row);
          const byVenue = acc.venue.get(row.homeAway);
          if (byVenue) addGame(byVenue.get(tier3), row);
        }
      }
      const tier4 = tier4Labels.get(row.restTier4.trim());
      if (tier4) {
        for (const bucketKey of ['all', sKey]) {
          addGame(restAccBySeason.get(bucketKey).detail.get(tier4), row);
        }
      }
    }

    // Pair home & away rows by game_id for rest-differential analysis
    for (const pair of gamesById.values()) {
      if (pair.length !== 2) continue;
      const homeRow = pair.find(r => r.homeAway === 'home');
      const awayRow = pair.find(r => r.homeAway === 'away');
      if (!homeRow || !awayRow) continue;
      const hTier = tier3Labels.get(homeRow.restTier3.trim());
      const aTier = tier3Labels.get(awayRow.restTier3.trim());
      if (!hTier || !aTier) continue;
      const matchupKey = classifyMatchup(hTier, aTier);
      const homeWin = homeRow.score > homeRow.opponentScore ? 1 : 0;
      const homeMargin = homeRow.score - homeRow.opponentScore;
      const sKey = String(homeRow.season);
      for (const bucketKey of ['all', sKey]) {
        const mAcc = matchupAccBySeason.get(bucketKey);
        if (!mAcc) continue;
        if (matchupKey && mAcc.groups.has(matchupKey)) {
          const g = mAcc.groups.get(matchupKey);
          g.games++;
          g.homeWins += homeWin;
          g.homeMargin += homeMargin;
        }
        const cell = mAcc.matrix.get(`${hTier}|${aTier}`);
        if (cell) {
          cell.games++;
          cell.homeWins += homeWin;
          cell.homeMargin += homeMargin;
        }
      }
    }

    const formatNoAllCaps = val => {
      const raw = (val || '').trim();
      return raw.replace(/\b([A-Z]{2,})\b/g, w => w[0] + w.slice(1).toLowerCase());
    };
    const teamMeta = new Map(teamRows.map(row => [row.team_id, {
      name: formatNoAllCaps(row.team_name),
      conference_name: formatNoAllCaps((row.conference_name || '').trim() || 'Independent / Other'),
      conference_short_name: formatNoAllCaps((row.conference_short_name || '').trim() || 'Other'),
    }]));

    const teamColors = new Map();
    for (const row of colorRows) {
      if (!/^#[0-9a-f]{6}$/i.test(row.primary_color_hex)) {
        throw new Error(`Invalid primary color in colors.csv for team ID ${row.team_id}`);
      }
      if (teamColors.has(row.team_id)) {
        throw new Error(`Duplicate team ID in colors.csv: ${row.team_id}`);
      }
      teamColors.set(row.team_id, {
        primary: row.primary_color_hex,
        secondary: /^#[0-9a-f]{6}$/i.test(row.secondary_color_hex || '') ? row.secondary_color_hex : '#FFFFFF',
      });
    }

    const teamResults = [];
    const confCounts = new Map();
    for (const [id, stats] of teams) {
      if (!teamMeta.has(id) || !teamColors.has(id) || stats.home_games < 20 || stats.away_games < 20) continue;
      const meta = teamMeta.get(id);
      const colors = teamColors.get(id);
      const homePct = (stats.home_wins / stats.home_games) * 100;
      const awayPct = (stats.away_wins / stats.away_games) * 100;
      teamResults.push({
        team_location: meta.name,
        conference_name: meta.conference_name,
        conference_short_name: meta.conference_short_name,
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
        team_color: colors.primary,
        team_secondary_color: colors.secondary,
      });
      if (!confCounts.has(meta.conference_short_name)) {
        confCounts.set(meta.conference_short_name, {
          short: meta.conference_short_name,
          full: meta.conference_name,
          count: 0,
        });
      }
      confCounts.get(meta.conference_short_name).count++;
    }

    const conferences = [...confCounts.values()].sort((a, b) => d3.ascending(a.short, b.short));

    const seasonResults = [...seasons.values()].map(stats => {
      const { wins, margin, fg, turnovers, points, opponentPoints, fga, ...row } = stats;
      return {
        ...row,
        win_pct: round1((wins / stats.games) * 100),
        avg_margin: round1(margin / stats.games),
        avg_pts: round1(points / stats.games),
        opp_pts: round1(opponentPoints / stats.games),
        avg_fg_pct: round1(fg / stats.games),
        avg_turnovers: round1(turnovers / stats.games),
        avg_fga: round1(fga / stats.games),
      };
    }).sort((a, b) => a.season - b.season || a.team_home_away.localeCompare(b.team_home_away));

    const restBySeason = {};
    for (const [sKey, acc] of restAccBySeason.entries()) {
      const finalized = finalizeRestAccumulator(acc);
      const mFinalized = finalizeMatchupAccumulator(matchupAccBySeason.get(sKey));
      restBySeason[sKey] = {
        ...finalized,
        ...mFinalized,
      };
    }

    const boxDistributions = {};
    for (const [sKey, raw] of distRawBySeason.entries()) {
      boxDistributions[sKey] = {
        home: {
          margin: summarizeDistribution(raw.home.margin),
          pts: summarizeDistribution(raw.home.pts),
          fg_pct: summarizeDistribution(raw.home.fg_pct),
          turnovers: summarizeDistribution(raw.home.turnovers),
        },
        away: {
          margin: summarizeDistribution(raw.away.margin),
          pts: summarizeDistribution(raw.away.pts),
          fg_pct: summarizeDistribution(raw.away.fg_pct),
          turnovers: summarizeDistribution(raw.away.turnovers),
        },
      };
    }

    const allRest = restBySeason.all;

    return {
      seasons: seasonResults,
      teams: teamResults.sort((a, b) => a.home_advantage - b.home_advantage),
      conferences,
      boxDistributions,
      rest: allRest.rest,
      restDetail: allRest.restDetail,
      restVenue: allRest.restVenue,
      restMatchups: allRest.restMatchups,
      restMatrix: allRest.restMatrix,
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
      gameId: row.game_id,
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
