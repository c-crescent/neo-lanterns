# Neo Lanterns: game design outline

## Pillars

1. **Territory:** districts form a graph. Factions build influence in a district; the one with the most (above a threshold) owns it and collects its income.
2. **Factions:** a reputation matrix between all factions. Raids, alliances, betrayals and random events move it. Hostility drives AI targeting.
3. **Mercenaries:** rare, powerful characters hired on contracts. Their traits and loyalty shape missions. A merc with low loyalty can be bought out by a rival.
4. **Seeds:** the seed decides map, factions, mercs and events. Players can share seeds and compare runs.

## Roadmap

- [x] Seeded RNG, world generation, basic tick (income, AI expansion, ownership, diplomatic drift)
- [x] Action log, replayable versioned saves, push-influence action
- [x] Voronoi district map; neighbours = cells sharing a border (rules v2)
- [x] 20 districts with a circular city centre; more district traits (plaza, highrise, industrial) (rules v4)
- [ ] More player actions: raid, defend, negotiate
- [ ] Merc contracts, missions and combat resolution
- [ ] Event deck (seeded), district traits with real effects
- [ ] Win and lose conditions, score screen
- [ ] Move the map to PixiJS and set the art direction
