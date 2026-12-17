# The Home Edge: Venue Advantage & Rest Intervals

A ten-season quantitative study of women's Division I college basketball examining home-court advantage and the relationship between rest intervals and team performance from 2017–2026.

## Live Demo

https://maceew.github.io/MiniProject1/

## Project Overview

The project explores win rate, scoring margin, shooting percentage, turnovers, venue, and rest. It includes team comparisons, season filters, rest-tier analysis, rest-differential matchups, and a home/away rest matrix.

## Data

Source: the official **2027 Love Data Week NCAA Women's Basketball dataset**, including regular-season Division I game logs and team data for 2017–2026.

Prepared project files:

- `cleaned_team_box.csv` — team game-box records
- `cleaned_teams.csv` — team metadata
- `colors.csv` — team conference/color metadata

Data preparation included:

- Filtering to regular-season games
- Pairing opponent scores and game-level rest matchups by `game_id`
- Removing duplicate and incomplete records
- Calculating rest intervals within each season
- Joining team conference and color metadata

## Features

- Season filtering across all 10 seasons
- 2021 empty-arena and 2026 latest-season views
- Home-versus-away scatter and edge-swarm views
- Qualified-team leaderboard and filters
- Performance metrics for win rate, margin, field-goal percentage, and turnovers
- Rest-tier and venue analysis
- Rest-differential matchup analysis
- 3×3 home × away rest matrix

## Technologies

- HTML5
- CSS
- JavaScript
- D3.js v7
- CSV data
