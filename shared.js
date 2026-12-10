/* Shared utilities & rest analytics renderer for Home Court */
(function (global) {
  const tip = d3.select('#tip');

  function showTip(event, html) {
    tip
      .style('opacity', 1)
      .html(html)
      .style('left', event.pageX + 14 + 'px')
      .style('top', event.pageY - 38 + 'px');
  }

  function hideTip() {
    tip.style('opacity', 0);
  }

  function fmtSigned(val, decimals = 1, suffix = '') {
    const n = Number(val);
    if (!Number.isFinite(n)) return '—';
    const prefix = n > 0 ? '+' : '';
    return prefix + n.toFixed(decimals) + suffix;
  }

  const REST_METRICS = {
    win_pct: {
      label: 'Win rate',
      fmt: v => Number(v).toFixed(1) + '%',
      max: 65,
    },
    avg_margin: {
      label: 'Avg margin',
      fmt: v => fmtSigned(v, 1, ' pts'),
      max: 6,
      diverging: true,
    },
    avg_fg_pct: {
      label: 'Shooting %',
      fmt: v => Number(v).toFixed(1) + '%',
      max: 50,
    },
    avg_turnovers: {
      label: 'Turnovers',
      fmt: v => Number(v).toFixed(1),
      max: 22,
    },
  };

  function normalizeRestRows(rows) {
    return (rows || []).map(d => ({
      rest_group: d.rest_group,
      games: Number(d.games),
      win_pct: Number(d.win_pct),
      avg_margin: Number(d.avg_margin),
      avg_fg_pct: Number(d.avg_fg_pct),
      avg_turnovers: Number(d.avg_turnovers),
    }));
  }

  function normalizeVenueRows(rows) {
    return (rows || []).map(d => ({
      team_home_away: d.team_home_away,
      rest_group: d.rest_group,
      games: Number(d.games),
      win_pct: Number(d.win_pct),
      avg_margin: Number(d.avg_margin),
    }));
  }

  function normalizeDiffRows(rows) {
    return (rows || []).map(d => ({
      diff_group: d.diff_group,
      games: Number(d.games),
      home_win_pct: Number(d.home_win_pct),
      avg_home_margin: Number(d.avg_home_margin),
      home_fg_pct: Number(d.home_fg_pct ?? 0),
      away_fg_pct: Number(d.away_fg_pct ?? 0),
    }));
  }

  function renderRestModule({
    restRaw,
    detailRaw,
    venueRaw,
    diffRaw = [],
    restBySeason = null,
    barsSelector = '#restBars',
    toggleSelector = '#metricToggle',
    tableSelector = '#restTable',
    detailTableSelector = '#restDetailTable',
    detailNoteSelector = '#restDetailNote',
    venueChartSelector = '#venueChart',
    diffChartSelector = '#restDiffChart',
    diffNoteSelector = '#restDiffNote',
    narrativeSelector = null,
  }) {
    const seasonStore = restBySeason || {
      all: {
        rest: restRaw || [],
        restDetail: detailRaw || [],
        restVenue: venueRaw || [],
        restDiff: diffRaw || [],
      },
    };

    let currentSeason = 'all';
    let activeMetric = 'win_pct';
    let currentRestRows = [];

    function renderBars(restRows) {
      const cfg = REST_METRICS[activeMetric];
      const rows = d3.select(barsSelector)
        .selectAll('div.hbar-row')
        .data(restRows, d => d.rest_group)
        .join(enter => {
          const r = enter.append('div').attr('class', 'hbar-row');
          r.append('span').attr('class', 'hbar-name');
          const track = r.append('div').attr('class', 'hbar-track');
          track.append('div').attr('class', 'hbar-fill');
          r.append('span').attr('class', 'hbar-val num');
          return r;
        });

      rows.select('.hbar-name').text(d => d.rest_group);
      rows.select('.hbar-fill')
        .style('background', d => {
          if (d.rest_group === 'Consecutive day') return 'var(--accent)';
          if (d.rest_group === '1 day off') return 'var(--secondary)';
          return 'var(--ink)';
        })
        .transition()
        .duration(260)
        .style('width', d => {
          const val = d[activeMetric];
          if (cfg.diverging) {
            return Math.min(100, (Math.abs(val) / cfg.max) * 100) + '%';
          }
          return Math.min(100, Math.max(2, (val / cfg.max) * 100)) + '%';
        });

      rows.select('.hbar-val').text(d => cfg.fmt(d[activeMetric]));
    }

    function buildRestTable(selector, rows, firstColLabel, highlightSweetSpot) {
      const table = d3.select(selector);
      if (table.empty() || !rows.length) return;
      table.html('');
      const totalGames = d3.sum(rows, d => d.games);
      const peakWin = highlightSweetSpot ? d3.max(rows, d => d.win_pct) : null;

      const thead = table.append('thead').append('tr');
      thead.selectAll('th')
        .data([firstColLabel, 'Games', 'Share', 'Win %', 'Avg margin', 'FG %', 'Turnovers'])
        .join('th')
        .text(d => d);

      const tbody = table.append('tbody');
      const trs = tbody.selectAll('tr')
        .data(rows)
        .join('tr')
        .attr('class', d => (highlightSweetSpot && d.rest_group === '2-3 days off' ? 'is-sweet-spot' : null));

      trs.each(function (d) {
        const tr = d3.select(this);
        const isPeak = highlightSweetSpot && d.rest_group === '2-3 days off' && d.win_pct === peakWin;
        const firstCell = tr.append('td').attr('class', 'align-left');
        firstCell.append('span').text(d.rest_group);
        if (isPeak) {
          firstCell.append('span').attr('class', 'sweet-spot-tag').text('Sweet spot');
        } else if (highlightSweetSpot && d.rest_group === '4+ days off') {
          firstCell.append('span').attr('class', 'rust-tag').text('Rust dip');
        }

        const cells = [
          { text: d3.format(',')(d.games), cls: 'num' },
          { text: totalGames ? ((d.games / totalGames) * 100).toFixed(1) + '%' : '—', cls: 'num' },
          { text: d.win_pct.toFixed(1) + '%', cls: 'num' },
          { text: fmtSigned(d.avg_margin, 1), cls: d.avg_margin >= 0 ? 'num edge-pos' : 'num edge-neg' },
          { text: d.avg_fg_pct.toFixed(1) + '%', cls: 'num' },
          { text: d.avg_turnovers.toFixed(1), cls: 'num' },
        ];
        cells.forEach(c => tr.append('td').attr('class', c.cls).text(c.text));
      });
    }

    function renderVenueChart(venueRows) {
      const svg = d3.select(venueChartSelector);
      if (svg.empty() || !venueRows.length) return;
      svg.html('');
      const W = 760;
      const H = 300;
      const m = { top: 26, right: 20, bottom: 44, left: 48 };
      const groups = [...new Set(venueRows.map(d => d.rest_group))];
      const x0 = d3.scaleBand().domain(groups).range([m.left, W - m.right]).paddingInner(0.28);
      const x1 = d3.scaleBand().domain(['home', 'away']).range([0, x0.bandwidth()]).padding(0.14);
      const maxWin = d3.max(venueRows, d => d.win_pct) || 75;
      const y = d3.scaleLinear().domain([0, Math.max(75, Math.ceil((maxWin + 8) / 5) * 5)]).range([H - m.bottom, m.top]);

      svg.append('g')
        .selectAll('line')
        .data([25, 50, 75])
        .join('line')
        .attr('class', d => (d === 50 ? 'ref-line' : 'grid-line'))
        .attr('x1', m.left)
        .attr('x2', W - m.right)
        .attr('y1', d => y(d))
        .attr('y2', d => y(d));

      svg.append('g')
        .attr('class', 'axis')
        .attr('transform', `translate(0,${H - m.bottom})`)
        .call(d3.axisBottom(x0).tickSize(0).tickPadding(10));

      svg.append('g')
        .attr('class', 'axis')
        .attr('transform', `translate(${m.left},0)`)
        .call(d3.axisLeft(y).ticks(4).tickValues([0, 25, 50, 75]).tickFormat(d => d + '%'));

      svg.append('g')
        .selectAll('rect')
        .data(venueRows)
        .join('rect')
        .attr('x', d => x0(d.rest_group) + x1(d.team_home_away))
        .attr('width', x1.bandwidth())
        .attr('y', d => y(d.win_pct))
        .attr('height', d => y(0) - y(d.win_pct))
        .attr('rx', 3)
        .attr('fill', d => (d.team_home_away === 'home' ? 'var(--accent)' : 'var(--secondary)'))
        .on('mousemove', (e, d) => {
          const side = d.team_home_away === 'home' ? 'Home' : 'Away';
          showTip(
            e,
            `<strong>${d.rest_group} &middot; ${side}</strong><br>` +
              `Win rate: <strong>${d.win_pct.toFixed(1)}%</strong> (${d3.format(',')(d.games)} games)<br>` +
              `Avg margin: ${fmtSigned(d.avg_margin, 1, ' pts')}`
          );
        })
        .on('mouseleave', hideTip);

      svg.append('g')
        .selectAll('text.bar-val')
        .data(venueRows)
        .join('text')
        .attr('class', 'bar-val')
        .attr('x', d => x0(d.rest_group) + x1(d.team_home_away) + x1.bandwidth() / 2)
        .attr('y', d => y(d.win_pct) - 7)
        .attr('text-anchor', 'middle')
        .attr('font-size', 12.5)
        .attr('font-weight', 600)
        .attr('fill', 'var(--ink)')
        .text(d => (d.games ? d.win_pct.toFixed(1) + '%' : '—'));

      svg.append('text')
        .attr('x', W - m.right)
        .attr('y', y(50) - 6)
        .attr('text-anchor', 'end')
        .attr('font-size', 11)
        .attr('font-weight', 500)
        .attr('fill', 'var(--muted)')
        .text('50% parity');
    }

    function renderDiffChart(diffRows) {
      const svg = d3.select(diffChartSelector);
      if (svg.empty()) return;
      svg.html('');

      if (!diffRows.length || diffRows.every(d => d.games === 0)) {
        svg.append('text')
          .attr('x', 20)
          .attr('y', 40)
          .attr('fill', 'var(--muted)')
          .attr('font-size', 13)
          .text('No paired home/away rest data available for this selection.');
        return;
      }

      const W = 760;
      const H = 250;
      const m = { top: 26, right: 150, bottom: 32, left: 186 };
      const y = d3.scaleBand()
        .domain(diffRows.map(d => d.diff_group))
        .range([m.top, H - m.bottom])
        .padding(0.28);

      const maxPct = d3.max(diffRows, d => d.home_win_pct) || 75;
      const x = d3.scaleLinear()
        .domain([0, Math.max(80, Math.ceil((maxPct + 6) / 10) * 10)])
        .range([m.left, W - m.right]);

      svg.append('g')
        .selectAll('line.grid-line')
        .data([25, 50, 75].filter(v => v <= x.domain()[1]))
        .join('line')
        .attr('class', d => (d === 50 ? 'ref-line' : 'grid-line'))
        .attr('x1', d => x(d))
        .attr('x2', d => x(d))
        .attr('y1', m.top)
        .attr('y2', H - m.bottom);

      svg.append('text')
        .attr('x', x(50))
        .attr('y', m.top - 8)
        .attr('text-anchor', 'middle')
        .attr('font-size', 11)
        .attr('fill', 'var(--muted)')
        .text('50% parity');

      const evenRow = diffRows.find(d => d.diff_group === 'Even rest');
      if (evenRow && evenRow.games > 0) {
        svg.append('line')
          .attr('x1', x(evenRow.home_win_pct))
          .attr('x2', x(evenRow.home_win_pct))
          .attr('y1', m.top)
          .attr('y2', H - m.bottom)
          .attr('stroke', 'var(--ink)')
          .attr('stroke-width', 1.2)
          .attr('stroke-dasharray', '2 3');

        svg.append('text')
          .attr('x', x(evenRow.home_win_pct))
          .attr('y', m.top - 8)
          .attr('text-anchor', 'middle')
          .attr('font-size', 11)
          .attr('font-weight', 600)
          .attr('fill', 'var(--ink)')
          .text(`Even: ${evenRow.home_win_pct.toFixed(1)}%`);
      }

      svg.append('g')
        .attr('class', 'axis')
        .attr('transform', `translate(0,${H - m.bottom})`)
        .call(d3.axisBottom(x).tickValues([0, 25, 50, 75].filter(v => v <= x.domain()[1])).tickFormat(d => d + '%'));

      svg.append('g')
        .attr('class', 'axis')
        .attr('transform', `translate(${m.left},0)`)
        .call(d3.axisLeft(y).tickSize(0).tickPadding(10));

      const barColor = d => {
        if (d.diff_group.startsWith('Home ')) return 'var(--accent)';
        if (d.diff_group === 'Even rest') return 'var(--ink)';
        return 'var(--secondary)';
      };

      svg.append('g')
        .selectAll('rect')
        .data(diffRows)
        .join('rect')
        .attr('x', x(0))
        .attr('y', d => y(d.diff_group))
        .attr('width', d => (d.games ? Math.max(2, x(d.home_win_pct) - x(0)) : 0))
        .attr('height', y.bandwidth())
        .attr('rx', 3)
        .attr('fill', barColor)
        .on('mousemove', (e, d) => {
          showTip(
            e,
            `<strong>${d.diff_group}</strong><br>` +
              `Home win rate: <strong>${d.home_win_pct.toFixed(1)}%</strong> (${d3.format(',')(d.games)} games)<br>` +
              `Avg home margin: ${fmtSigned(d.avg_home_margin, 1, ' pts')}<br>` +
              `FG%: ${d.home_fg_pct.toFixed(1)}% home vs. ${d.away_fg_pct.toFixed(1)}% away`
          );
        })
        .on('mouseleave', hideTip);

      svg.append('g')
        .selectAll('text.diff-val')
        .data(diffRows)
        .join('text')
        .attr('class', 'diff-val num')
        .attr('x', d => (d.games ? x(d.home_win_pct) + 8 : x(0) + 8))
        .attr('y', d => y(d.diff_group) + y.bandwidth() / 2 + 4)
        .attr('font-size', 12)
        .attr('font-weight', 600)
        .attr('fill', 'var(--ink)')
        .text(d => (d.games ? `${d.home_win_pct.toFixed(1)}% (${fmtSigned(d.avg_home_margin, 1)}, n=${d3.format(',')(d.games)})` : 'No games'));

      if (diffNoteSelector) {
        const homeAdv = diffRows.find(d => d.diff_group === 'Home rested vs. Away B2B');
        const awayAdv = diffRows.find(d => d.diff_group === 'Away rested vs. Home B2B');
        if (evenRow && homeAdv && awayAdv && evenRow.games && homeAdv.games && awayAdv.games) {
          const lift = homeAdv.home_win_pct - evenRow.home_win_pct;
          const drop = awayAdv.home_win_pct - evenRow.home_win_pct;
          d3.select(diffNoteSelector).html(
            `When both teams share equal rest, home teams win <strong>${evenRow.home_win_pct.toFixed(1)}%</strong> (${fmtSigned(evenRow.avg_home_margin, 1)} pts). ` +
            `Facing a road team on zero days rest lifts home win rate to <strong>${homeAdv.home_win_pct.toFixed(1)}%</strong> (${fmtSigned(lift, 1, ' pp')}), ` +
            `while a home back-to-back against a rested visitor cuts it to <strong>${awayAdv.home_win_pct.toFixed(1)}%</strong> (${fmtSigned(drop, 1, ' pp')}).`
          );
        }
      }
    }

    function renderSeason(seasonKey) {
      currentSeason = String(seasonKey || 'all');
      const slice = seasonStore[currentSeason] || seasonStore.all;
      const restRows = normalizeRestRows(slice.rest);
      const detailRows = normalizeRestRows(slice.restDetail);
      const venueRows = normalizeVenueRows(slice.restVenue);
      const diffRows = normalizeDiffRows(slice.restDiff);
      currentRestRows = restRows;

      if (narrativeSelector) {
        const b2b = restRows.find(d => d.rest_group === 'Consecutive day');
        const rested = restRows.find(d => d.rest_group === '2+ days off');
        const scopeLabel = currentSeason === 'all' ? 'Across 2017–2026' : `In the ${currentSeason} regular season`;
        if (b2b && rested && b2b.games && rested.games) {
          const gap = rested.win_pct - b2b.win_pct;
          d3.select(narrativeSelector).html(
            `${scopeLabel}, teams win <strong>${b2b.win_pct.toFixed(1)}%</strong> of consecutive-day games (${d3.format(',')(b2b.games)} games) versus <strong>${rested.win_pct.toFixed(1)}%</strong> with two or more days off &mdash; a <strong>${fmtSigned(gap, 1, ' pp')}</strong> difference.`
          );
        }
      }

      if (detailNoteSelector && detailRows.length) {
        const sweet = detailRows.find(d => d.rest_group === '2-3 days off');
        const rust = detailRows.find(d => d.rest_group === '4+ days off');
        if (sweet && rust && sweet.games && rust.games) {
          const dip = rust.win_pct - sweet.win_pct;
          d3.select(detailNoteSelector).html(
            `<strong>Rest vs. rust sweet spot:</strong> Win rate peaks at <strong>2&ndash;3 days off (${sweet.win_pct.toFixed(1)}%, ${fmtSigned(sweet.avg_margin, 1)} margin)</strong> before ${dip < 0 ? 'slipping' : 'shifting'} at <strong>4+ days off (${rust.win_pct.toFixed(1)}%, ${fmtSigned(rust.avg_margin, 1)} margin)</strong>.`
          );
        }
      }

      renderBars(restRows);
      buildRestTable(tableSelector, restRows, 'Rest tier', false);
      if (detailRows.length) {
        buildRestTable(detailTableSelector, detailRows, 'Detailed interval', true);
      }
      renderVenueChart(venueRows);
      renderDiffChart(diffRows);
    }

    d3.selectAll(`${toggleSelector} button`).on('click', function () {
      activeMetric = this.dataset.metric;
      d3.selectAll(`${toggleSelector} button`).attr('aria-pressed', function () {
        return this.dataset.metric === activeMetric ? 'true' : 'false';
      });
      renderBars(currentRestRows);
    });

    renderSeason('all');

    return {
      restRows: currentRestRows,
      setSeason: renderSeason,
    };
  }

  global.CourtEdge = {
    showTip,
    hideTip,
    fmtSigned,
    renderRestModule,
  };
})(window);
