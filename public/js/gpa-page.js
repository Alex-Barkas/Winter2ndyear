import { Prefs, escapeHtml } from './ui-utils.js';

const TRANSCRIPT = window.__TRANSCRIPT || [];
const GRADE_POINTS = window.__GRADE_POINTS || {};
const GRADE_POINTS_4 = window.__GRADE_POINTS_4 || {};
const GRADE_OPTIONS = Object.keys(GRADE_POINTS);

const OVERRIDES_KEY = 'gpa_overrides';
// { [courseCode]: { units: number|null, grade: string|null } }
let overrides = Prefs.get(OVERRIDES_KEY, {});

function findCourseAndTerm(code) {
    for (const term of TRANSCRIPT) {
        const course = term.courses.find((c) => c.code === code);
        if (course) return { course, term };
    }
    return {};
}

// Effective units/grade for a course: an override always wins over the
// transcript default, including an explicit override back to null (clearing
// a field the user had filled in).
function effective(course) {
    const o = overrides[course.code];
    const units = o && Object.prototype.hasOwnProperty.call(o, 'units') ? o.units : course.units;
    const grade = o && Object.prototype.hasOwnProperty.call(o, 'grade') ? o.grade : course.grade;
    return { units, grade };
}

function fmtGpa(points, units) {
    if (!units || units <= 0) return '—';
    return (points / units).toFixed(2);
}

const ranges = {
    'A+': '90–100', A: '85–89.9', 'A-': '80–84.9',
    'B+': '77–79.9', B: '73–76.9', 'B-': '70–72.9',
    'C+': '67–69.9', C: '63–66.9', 'C-': '60–62.9',
    'D+': '57–59.9', D: '53–56.9', 'D-': '50–52.9', F: '0–49.9',
};

const list = document.getElementById('gpa-terms');
const reset = document.getElementById('reset-gpa');
const courses = TRANSCRIPT.flatMap(term => term.courses);

function totals(rows) {
    let units = 0, points = 0, capped = 0;
    for (const row of rows) {
        const weight = Number(row.units);
        if (!(weight > 0) || !Object.hasOwn(GRADE_POINTS, row.grade)) continue;
        units += weight;
        points += weight * GRADE_POINTS[row.grade];
        capped += weight * GRADE_POINTS_4[row.grade];
    }
    return { units, points, gpa: fmtGpa(points, units), comparison: fmtGpa(capped, units) };
}

function renderRow(course) {
    const code = escapeHtml(course.code);
    const { grade, units } = effective(course);
    return `<div class="gpa-row" data-course="${code}">
        <div><b>${code}</b><small>${escapeHtml(course.name)}</small>
            <button hidden type="button">Restore ${course.grade || 'blank'} · ${course.units} units</button>
        </div>
        <label>Units<input aria-label="${code} units" type="number" inputmode="decimal"
            min="0.01" step="any" placeholder="Units" value="${escapeHtml(units)}"></label>
        <label>Grade<select aria-label="${code} grade">
            <option value="">Choose grade</option>
            ${GRADE_OPTIONS.map(g => `<option value="${g}" ${grade === g ? 'selected' : ''}>${g} · ${ranges[g]}%</option>`).join('')}
        </select></label>
        <span class="grade-value"></span>
    </div>`;
}

function renderTerm(term) {
    const complete = term.status === 'complete';
    const changed = term.courses.some(c => overrides[c.code]);
    return `<details class="gpa-term" data-term="${term.term}" ${!complete || changed ? 'open' : ''}>
        <summary>${escapeHtml(term.label)} <span></span></summary>
        ${term.estimatedUnits ? '<p>Units are estimated from the course calendar. Adjust them to match SOLUS.</p>' : ''}
        ${term.courses.map(renderRow).join('')}
    </details>`;
}

function updateRow(row, course) {
    const { units, grade } = effective(course);
    row.querySelector('button').hidden = !overrides[course.code];
    row.querySelector('.grade-value').textContent = !(units > 0)
        ? 'Enter units above 0' : grade ? GRADE_POINTS[grade].toFixed(1) + ' / 4.3' : 'Skipped';
}

function recompute() {
    for (const term of TRANSCRIPT) {
        const result = totals(term.courses.map(effective));
        const changed = term.status === 'complete' && term.courses.some(c => overrides[c.code]);
        list.querySelector(`[data-term="${term.term}"] summary span`).textContent =
            (changed ? 'Edited · ' : '') + 'Term GPA ' + result.gpa;
    }
    const result = totals(courses.map(effective));
    document.getElementById('projection').textContent = result.gpa;
    document.getElementById('gpa-math').textContent = result.units
        ? `Projection: ${+result.points.toFixed(4)} points ÷ ${+result.units.toFixed(3)} units = ${result.gpa}. With A+ capped at 4.0: ${result.comparison} / 4.0.`
        : 'Choose a grade and enter positive units to begin.';
    reset.disabled = !courses.some(c => overrides[c.code]);
}

function render() {
    const planned = TRANSCRIPT.filter(t => t.status !== 'complete').reverse();
    const completed = TRANSCRIPT.filter(t => t.status === 'complete').reverse();
    list.innerHTML = planned.map(renderTerm).join('') +
        '<h2>Completed terms</h2>' + completed.map(renderTerm).join('');
    for (const row of list.querySelectorAll('[data-course]')) {
        updateRow(row, findCourseAndTerm(row.dataset.course).course);
    }
    recompute();
}

function edit(row, restore) {
    const code = row.dataset.course;
    const { course, term } = findCourseAndTerm(code);
    const input = row.querySelector('input');
    const select = row.querySelector('select');
    const units = input.validity.valid && input.value ? input.valueAsNumber : null;
    const grade = select.value || null;
    if (restore || (units === course.units && grade === course.grade)) {
        delete overrides[code];
    } else {
        if (term.status === 'complete' && !overrides[code] &&
            !confirm(`Try a different result for ${code}? Only the projection will change.`)) {
            input.value = course.units;
            select.value = course.grade;
            return;
        }
        overrides[code] = { units, grade };
    }
    if (restore) {
        input.value = course.units;
        select.value = course.grade || '';
        select.focus();
    }
    Prefs.set(OVERRIDES_KEY, overrides);
    updateRow(row, course);
    recompute();
}

list.addEventListener('input', event => {
    if (event.target.matches('input')) edit(event.target.closest('[data-course]'), false);
});
list.addEventListener('change', event => {
    if (event.target.matches('select')) edit(event.target.closest('[data-course]'), false);
});
list.addEventListener('click', event => {
    if (event.target.matches('button')) edit(event.target.closest('[data-course]'), true);
});
reset.addEventListener('click', () => {
    if (!confirm('Clear all estimates and restore transcript grades and default units?')) return;
    overrides = {};
    Prefs.set(OVERRIDES_KEY, overrides);
    render();
});

document.getElementById('baseline').textContent = totals(courses).gpa;
render();
