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
    return rows.map(d => ({
      rest_group: d.rest_group,
      games: Number(d.games),
      win_pct: Number(d.win_pct),
      avg_margin: Number(d.avg_margin),
      avg_fg_pct: Number(d.avg_fg_pct),
      avg_turnovers: Number(d.avg_turnovers),
    }));
  }

  function normalizeVenueRows(rows) {
    return rows.map(d => ({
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
    barsSelector = '#restBars',
    toggleSelector = '#metricToggle',
    tableSelector = '#restTable',
    detailTableSelector = '#restDetailTable',
    venueChartSelector = '#venueChart',
    narrativeSelector = null,
  }) {
    const restRows = normalizeRestRows(restRaw);
    const detailRows = normalizeRestRows(detailRaw || []);
    const venueRows = normalizeVenueRows(venueRaw);

    if (narrativeSelector) {
      const b2b = restRows.find(d => d.rest_group === 'Consecutive day');
      const rested = restRows.find(d => d.rest_group === '2+ days off');
      if (b2b && rested) {
        const gap = (rested.win_pct - b2b.win_pct).toFixed(1);
        d3.select(narrativeSelector).html(
          `Teams win <strong>${b2b.win_pct.toFixed(1)}%</strong> of games played on consecutive days, compared to <strong>${rested.win_pct.toFixed(1)}%</strong> with two or more days off &mdash; a <strong>${gap}-point gap</strong> measured within the same season.`
        );
      }
    }

    let activeMetric = 'win_pct';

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
        .duration(300)
        .style('width', d => {
          const val = d[activeMetric];
          if (cfg.diverging) {
            return Math.min(100, (Math.abs(val) / cfg.max) * 100) + '%';
          }
          return Math.min(100, Math.max(2, (val / cfg.max) * 100)) + '%';
        });

      rows.select('.hbar-val').text(d => cfg.fmt(d[activeMetric]));
    }

    d3.selectAll(`${toggleSelector} button`).on('click', function () {
      activeMetric = this.dataset.metric;
      d3.selectAll(`${toggleSelector} button`).attr('aria-pressed', function () {
        return this.dataset.metric === activeMetric ? 'true' : 'false';
      });
      renderBars();
    });
    renderBars();

    function buildRestTable(selector, rows, firstColLabel) {
      const table = d3.select(selector);
      if (table.empty() || !rows.length) return;
      table.html('');
      const totalGames = d3.sum(rows, d => d.games);
      const thead = table.append('thead').append('tr');
      thead.selectAll('th')
        .data([firstColLabel, 'Games', 'Share', 'Win %', 'Avg margin', 'FG %', 'Turnovers'])
        .join('th')
        .text(d => d);

      const tbody = table.append('tbody');
      const trs = tbody.selectAll('tr').data(rows).join('tr');
      trs.selectAll('td')
        .data(d => [
          { text: d.rest_group, cls: 'align-left' },
          { text: d3.format(',')(d.games), cls: 'num' },
          { text: totalGames ? ((d.games / totalGames) * 100).toFixed(1) + '%' : '—', cls: 'num' },
          { text: d.win_pct.toFixed(1) + '%', cls: 'num' },
          { text: fmtSigned(d.avg_margin, 1), cls: d.avg_margin >= 0 ? 'num edge-pos' : 'num edge-neg' },
          { text: d.avg_fg_pct.toFixed(1) + '%', cls: 'num' },
          { text: d.avg_turnovers.toFixed(1), cls: 'num' },
        ])
        .join('td')
        .attr('class', d => d.cls)
        .text(d => d.text);
    }

    buildRestTable(tableSelector, restRows, 'Rest tier');
    if (detailRows.length) {
      buildRestTable(detailTableSelector, detailRows, 'Detailed interval');
    }

    const svg = d3.select(venueChartSelector);
    if (!svg.empty() && venueRows.length) {
      svg.html('');
      const W = 760;
      const H = 300;
      const m = { top: 26, right: 20, bottom: 44, left: 48 };
      const groups = [...new Set(venueRows.map(d => d.rest_group))];
      const x0 = d3.scaleBand().domain(groups).range([m.left, W - m.right]).paddingInner(0.28);
      const x1 = d3.scaleBand().domain(['home', 'away']).range([0, x0.bandwidth()]).padding(0.14);
      const y = d3.scaleLinear().domain([0, 75]).range([H - m.bottom, m.top]);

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

    return { restRows, detailRows, venueRows };
  }

  global.CourtEdge = {
    showTip,
    hideTip,
    fmtSigned,
    renderRestModule,
  };
})(window);
