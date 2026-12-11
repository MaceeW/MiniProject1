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
    if (!Number.isFinite(n)) return '--';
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

  function renderRestModule({
    restRaw,
    detailRaw,
    venueRaw,
    matchupsRaw = [],
    matrixRaw = [],
    seasonLabel = '2017–2026',
    barsSelector = '#restBars',
    toggleSelector = '#metricToggle',
    tableSelector = '#restTable',
    detailTableSelector = '#restDetailTable',
    venueChartSelector = '#venueChart',
    diffChartSelector = '#restDiffChart',
    matrixSelector = '#restMatrix',
    narrativeSelector = null,
    diffNoteSelector = '#restDiffNote',
  }) {
    let restRows = normalizeRestRows(restRaw);
    let detailRows = normalizeRestRows(detailRaw);
    let venueRows = normalizeVenueRows(venueRaw);
    let matchupRows = Array.isArray(matchupsRaw) ? matchupsRaw : [];
    let matrixRows = Array.isArray(matrixRaw) ? matrixRaw : [];
    let currentSeasonLabel = seasonLabel;
    let activeMetric = 'win_pct';

    function renderNarrative() {
      if (!narrativeSelector) return;
      const b2b = restRows.find(d => d.rest_group === 'Consecutive day');
      const rested = restRows.find(d => d.rest_group === '2+ days off');
      if (b2b && rested) {
        const gap = (rested.win_pct - b2b.win_pct).toFixed(1);
        const scope = currentSeasonLabel === '2017–2026' ? 'across 2017–2026 regular seasons' : `in the ${currentSeasonLabel} regular season`;
        d3.select(narrativeSelector).html(
          `Teams win <strong>${b2b.win_pct.toFixed(1)}%</strong> of games played on consecutive days versus <strong>${rested.win_pct.toFixed(1)}%</strong> with two or more days off, a <strong>${gap}-point gap</strong> ${scope}.`
        );
      }
    }

    function renderBars() {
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
        .duration(280)
        .style('width', d => {
          const val = d[activeMetric];
          if (cfg.diverging) {
            return Math.min(100, Math.max(4, (Math.abs(val) / cfg.max) * 100)) + '%';
          }
          return Math.min(100, Math.max(2, (val / cfg.max) * 100)) + '%';
        });

      rows.select('.hbar-val').text(d => cfg.fmt(d[activeMetric]));
    }

    function buildRestTable(selector, rows, firstColLabel, highlightDetail = false) {
      const table = d3.select(selector);
      if (table.empty() || !rows.length) return;
      table.html('');
      const totalGames = d3.sum(rows, d => d.games);
      const thead = table.append('thead').append('tr');
      thead.selectAll('th')
        .data([firstColLabel, 'Games', 'Share', 'Win %', 'Avg margin', 'Fg %', 'Turnovers'])
        .join('th')
        .text(d => d);

      let peakWin = -Infinity;
      if (highlightDetail) {
        rows.forEach(r => { if (r.games > 0 && r.win_pct > peakWin) peakWin = r.win_pct; });
      }

      const tbody = table.append('tbody');
      rows.forEach(d => {
        const isSweetSpot = highlightDetail && d.rest_group === '2-3 days off' && d.win_pct === peakWin;
        const isRust = highlightDetail && d.rest_group === '4+ days off';
        const tr = tbody.append('tr').attr('class', isSweetSpot ? 'is-sweet-spot' : '');
        const firstTd = tr.append('td').attr('class', 'align-left');
        firstTd.append('span').text(d.rest_group);
        if (isSweetSpot) {
          firstTd.append('span').attr('class', 'table-badge badge-peak').text('Peak');
        } else if (isRust) {
          firstTd.append('span').attr('class', 'table-badge badge-dip').text('Slight dip');
        }
        tr.append('td').attr('class', 'num').text(d3.format(',')(d.games));
        tr.append('td').attr('class', 'num').text(totalGames ? ((d.games / totalGames) * 100).toFixed(1) + '%' : '--');
        tr.append('td').attr('class', 'num').style('font-weight', isSweetSpot ? 700 : null).text(d.win_pct.toFixed(1) + '%');
        tr.append('td').attr('class', d.avg_margin >= 0 ? 'num edge-pos' : 'num edge-neg').text(fmtSigned(d.avg_margin, 1));
        tr.append('td').attr('class', 'num').text(d.avg_fg_pct.toFixed(1) + '%');
        tr.append('td').attr('class', 'num').text(d.avg_turnovers.toFixed(1));
      });
    }

    function renderVenueChart() {
      const svg = d3.select(venueChartSelector);
      if (svg.empty() || !venueRows.length) return;
      svg.html('');
      const W = 760;
      const H = 300;
      const m = { top: 26, right: 20, bottom: 44, left: 48 };
      const groups = [...new Set(venueRows.map(d => d.rest_group))];
      const x0 = d3.scaleBand().domain(groups).range([m.left, W - m.right]).paddingInner(0.28);
      const x1 = d3.scaleBand().domain(['home', 'away']).range([0, x0.bandwidth()]).padding(0.14);
      const y = d3.scaleLinear().domain([0, 78]).range([H - m.bottom, m.top]);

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
        .attr('height', d => Math.max(0, y(0) - y(d.win_pct)))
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
        .text(d => d.win_pct.toFixed(1) + '%');

      svg.append('text')
        .attr('x', W - m.right)
        .attr('y', y(50) - 6)
        .attr('text-anchor', 'end')
        .attr('font-size', 11)
        .attr('font-weight', 500)
        .attr('fill', 'var(--muted)')
        .text('50% parity');
    }

    function renderDiffChart() {
      const svg = d3.select(diffChartSelector);
      if (svg.empty()) return;
      svg.html('');
      const visible = matchupRows.filter(d => d.games > 0);
      if (!visible.length) return;

      const W = 740;
      const H = 310;
      const m = { top: 24, right: 118, bottom: 34, left: 222 };
      const y = d3.scaleBand().domain(visible.map(d => d.label)).range([m.top, H - m.bottom]).padding(0.28);
      const x = d3.scaleLinear().domain([30, 85]).range([m.left, W - m.right]);

      if (diffNoteSelector) {
        const best = visible.find(d => d.key === 'home_rested_vs_away_b2b');
        const even2 = visible.find(d => d.key === 'even_2plus');
        const evenB2b = visible.find(d => d.key === 'even_b2b');
        if (best && even2 && evenB2b) {
          d3.select(diffNoteSelector).html(
            `When home teams are rested against a road back-to-back, home win rate jumps to <strong>${best.home_win_pct.toFixed(1)}%</strong> (${fmtSigned(best.home_avg_margin, 1, ' pts')}), compared with <strong>${even2.home_win_pct.toFixed(1)}%</strong> when both teams have 2+ days off and <strong>${evenB2b.home_win_pct.toFixed(1)}%</strong> when both play back-to-back (${d3.format(',')(evenB2b.games)} games in ${currentSeasonLabel}).`
          );
        }
      }

      svg.append('g')
        .selectAll('line')
        .data([40, 50, 60, 70, 80])
        .join('line')
        .attr('class', d => (d === 50 ? 'ref-line' : 'grid-line'))
        .attr('x1', d => x(d))
        .attr('x2', d => x(d))
        .attr('y1', m.top - 6)
        .attr('y2', H - m.bottom);

      svg.append('text')
        .attr('x', x(50))
        .attr('y', m.top - 10)
        .attr('text-anchor', 'middle')
        .attr('font-size', 10.5)
        .attr('fill', 'var(--muted)')
        .text('50% parity');

      svg.append('g')
        .attr('class', 'axis')
        .attr('transform', `translate(0,${H - m.bottom})`)
        .call(d3.axisBottom(x).tickValues([40, 50, 60, 70, 80]).tickFormat(d => d + '%'));

      // Track bars
      svg.append('g')
        .selectAll('rect.track')
        .data(visible)
        .join('rect')
        .attr('x', x(30))
        .attr('y', d => y(d.label))
        .attr('width', x(85) - x(30))
        .attr('height', y.bandwidth())
        .attr('rx', 4)
        .attr('fill', '#F4F0E8');

      const fillTone = tone => {
        if (tone === 'accent') return 'var(--accent)';
        if (tone === 'accent-soft') return '#E78B5B';
        if (tone === 'secondary') return 'var(--secondary)';
        if (tone === 'muted') return '#8E939B';
        return 'var(--ink)';
      };

      svg.append('g')
        .selectAll('rect.val-bar')
        .data(visible)
        .join('rect')
        .attr('x', x(30))
        .attr('y', d => y(d.label))
        .attr('width', d => Math.max(4, x(Math.min(85, Math.max(30, d.home_win_pct))) - x(30)))
        .attr('height', y.bandwidth())
        .attr('rx', 4)
        .attr('fill', d => fillTone(d.tone))
        .style('cursor', 'pointer')
        .on('mousemove', (e, d) => {
          showTip(
            e,
            `<strong>${d.label}</strong><br>` +
              `${d.sub}<br>` +
              `Home win rate: <strong>${d.home_win_pct.toFixed(1)}%</strong><br>` +
              `Home avg margin: ${fmtSigned(d.home_avg_margin, 1, ' pts')} &middot; ${d3.format(',')(d.games)} games`
          );
        })
        .on('mouseleave', hideTip);

      svg.append('g')
        .selectAll('text.row-label')
        .data(visible)
        .join('text')
        .attr('x', m.left - 10)
        .attr('y', d => y(d.label) + y.bandwidth() / 2 + 4)
        .attr('text-anchor', 'end')
        .attr('font-size', 12)
        .attr('font-weight', d => (d.key === 'home_rested_vs_away_b2b' ? 700 : 500))
        .attr('fill', 'var(--ink)')
        .text(d => d.label);

      svg.append('g')
        .selectAll('text.row-val')
        .data(visible)
        .join('text')
        .attr('x', W - m.right + 8)
        .attr('y', d => y(d.label) + y.bandwidth() / 2 + 4)
        .attr('font-size', 12)
        .attr('font-weight', 600)
        .attr('fill', 'var(--ink)')
        .text(d => `${d.home_win_pct.toFixed(1)}% (${d3.format(',')(d.games)})`);
    }

    function renderMatrix() {
      const container = d3.select(matrixSelector);
      if (container.empty() || !matrixRows.length) return;
      const tiers = ['Consecutive day', '1 day off', '2+ days off'];
      const shortLabel = { 'Consecutive day': '0 days', '1 day off': '1 day', '2+ days off': '2+ days' };
      const lookup = new Map(matrixRows.map(c => [`${c.homeRest}|${c.awayRest}`, c]));
      const color = d3.scaleLinear().domain([50, 62, 74]).range(['#EDF2F6', '#FAF1EB', '#D95D24']).clamp(true);

      let html = '<table class="matrix-table"><thead><tr><th>Home \\ Away</th>';
      tiers.forEach(a => { html += `<th>Away: ${shortLabel[a]}</th>`; });
      html += '</tr></thead><tbody>';

      tiers.forEach(h => {
        html += `<tr><th>Home: ${shortLabel[h]}</th>`;
        tiers.forEach(a => {
          const cell = lookup.get(`${h}|${a}`) || { games: 0, home_win_pct: 0, home_avg_margin: 0 };
          const bg = cell.games ? color(cell.home_win_pct) : '#F5F2EC';
          const darkText = cell.home_win_pct < 69;
          html += `<td style="background:${bg};color:${darkText ? 'var(--ink)' : '#fff'}" data-home="${h}" data-away="${a}">` +
            `<strong class="num">${cell.games ? cell.home_win_pct.toFixed(1) + '%' : '--'}</strong>` +
            `<span class="num">${cell.games ? fmtSigned(cell.home_avg_margin, 1) + ' pts · ' + d3.format(',')(cell.games) : '0 gms'}</span>` +
            `</td>`;
        });
        html += '</tr>';
      });
      html += '</tbody></table>';
      container.html(html);
    }

    function renderAll() {
      renderNarrative();
      renderBars();
      buildRestTable(tableSelector, restRows, 'Rest tier', false);
      if (detailRows.length) {
        buildRestTable(detailTableSelector, detailRows, 'Detailed interval', true);
      }
      renderVenueChart();
      renderDiffChart();
      renderMatrix();
    }

    d3.selectAll(`${toggleSelector} button`).on('click', function () {
      activeMetric = this.dataset.metric;
      d3.selectAll(`${toggleSelector} button`).attr('aria-pressed', function () {
        return this.dataset.metric === activeMetric ? 'true' : 'false';
      });
      renderBars();
    });

    renderAll();

    return {
      restRows,
      detailRows,
      venueRows,
      updateData({ restRaw: nextRest, detailRaw: nextDetail, venueRaw: nextVenue, matchupsRaw: nextMatchups, matrixRaw: nextMatrix, seasonLabel: nextLabel }) {
        restRows = normalizeRestRows(nextRest);
        detailRows = normalizeRestRows(nextDetail);
        venueRows = normalizeVenueRows(nextVenue);
        matchupRows = Array.isArray(nextMatchups) ? nextMatchups : [];
        matrixRows = Array.isArray(nextMatrix) ? nextMatrix : [];
        currentSeasonLabel = nextLabel || '2017–2026';
        renderAll();
      },
    };
  }

  global.CourtEdge = {
    showTip,
    hideTip,
    fmtSigned,
    renderRestModule,
  };
})(window);
