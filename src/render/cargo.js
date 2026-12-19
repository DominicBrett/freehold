import { box, beam, column, finish } from './geo.js';

// Origin at the bottom centre so the same freight sits on a wagon bed, quay or sling.
export function crate(size, plank = '#c1884b') {
  const parts = [box(plank, 0, 0.5, 0, 0.94, 0.94, 0.94)];
  for (const side of [-1, 1]) {
    for (const y of [0.07, 0.93]) parts.push(box('#774526', 0, y, 0, 1, 0.12, 1));
    parts.push(
      box('#6e4429', side * 0.35, 0.5, 0, 0.09, 1.01, 1.01),
      beam('#efbd7b', [-0.32, 0.12, side * 0.48], [0.32, 0.88, side * 0.48], 0.058),
      beam('#efbd7b', [side * 0.48, 0.12, -0.4], [side * 0.48, 0.88, 0.4], 0.058),
    );
  }
  return finish(parts).scale(size, size, size);
}

export function barrel(size) {
  const parts = [
    column('#9d532d', 0, 0.25, 0, 0.39, 0.33, 0.5),
    column('#b8733c', 0, 0.75, 0, 0.33, 0.39, 0.5),
    column('#dba663', 0, 1, 0, 0.29, 0.29, 0.012),
  ];
  for (const y of [0.09, 0.5, 0.91]) {
    const radius = y === 0.5 ? 0.405 : 0.36;
    parts.push(column('#403639', 0, y, 0, radius, radius, 0.073));
  }
  return finish(parts).scale(size, size, size);
}
