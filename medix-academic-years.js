/* MEDIX — Academic years catalog (2026/2027)
 * Shared data model for the student portal, admin and editor interfaces.
 * Block codes are scoped by academic_year + academic_term; never use a code alone
 * as a globally unique identifier.
 */
(function (global) {
  'use strict';
  const years = {
    1: {
      label: 'الفرقة الأولى', english: 'First Year',
      terms: {
        1: [
          ['B1','Introduction to Medicine','5 Weeks','20/9/2026 – 22/10/2026'],
          ['B2','Man & Environment','8 Weeks','25/10/2026 – 17/12/2026'],
          ['B3','Nutrition & Metabolism','5 Weeks','20/12/2026 – 21/1/2027']
        ],
        2: [
          ['B4','Growth & Development','6 Weeks','7/2/2027 – 18/3/2027'],
          ['B5','Principles of the Diseases','6 Weeks','21/3/2027 – 6/5/2027'],
          ['B6','Urinary System','5 Weeks','9/5/2027 – 17/6/2027']
        ]
      }
    },
    2: {
      label: 'الفرقة الثانية', english: 'Second Year',
      terms: {
        1: [
          ['B1','Musculoskeletal System & Integumentary System','9 Weeks','20/9/2026 – 19/11/2026'],
          ['B2','Cardiovascular System & Blood and Lymphatics','9 Weeks','22/11/2026 – 21/1/2027']
        ],
        2: [
          ['B3','Endocrine System & Reproductive System','8 Weeks','7/2/2027 – 8/4/2027'],
          ['B4','Respiratory System','6 Weeks','11/4/2027 – 20/5/2027'],
          ['B5','Psychology and Behavioral Sciences','4 Weeks','23/5/2027 – 24/6/2027']
        ]
      }
    },
    3: {
      label: 'الفرقة الثالثة', english: 'Third Year',
      terms: {
        1: [
          ['B1','Nervous System','6 Weeks','19/9/2026 – 29/10/2026'],
          ['B2','Special Senses','4 Weeks','1/11/2026 – 26/11/2026'],
          ['B3','Digestive System','6 Weeks','29/11/2026 – 7/1/2027']
        ],
        2: [
          ['B3','Anesthesiology & Critical Care','2 Weeks','7/2/2027 – 11/3/2027'],
          ['B4','Basic Radiology and Clinical Pathology','3 Weeks','7/2/2027 – 11/3/2027'],
          ['B5','Otorhinolaryngology','5 Weeks','14/3/2027 – 22/4/2027'],
          ['B6','Psychiatry','5 Weeks','25/4/2027 – 27/5/2027']
        ]
      }
    },
    4: {
      label: 'الفرقة الرابعة', english: 'Fourth Year',
      terms: {
        1: [
          ['B1','Infectious Diseases & Tropical Medicine','5 Weeks','19/9/2026 – 22/10/2026'],
          ['B2','Dermatology & Andrology','5 Weeks','25/10/2026 – 26/11/2026'],
          ['B3','Orthopedic Surgery & Traumatology','5 Weeks','29/11/2026 – 31/12/2026'],
          ['B4','Emergency Medicine','5 Weeks','3/1/2027 – 18/2/2027']
        ],
        2: [
          ['B1','Obstetrics & Gynecology','6 Weeks','21/3/2027 – 29/4/2027'],
          ['B2','Ophthalmology','6 Weeks','2/5/2027 – 10/6/2027'],
          ['B3','Pediatrics 1','6 Weeks','13/6/2027 – 22/7/2027']
        ]
      }
    },
    5: {
      label: 'الفرقة الخامسة', english: 'Fifth Year',
      terms: {
        1: [
          ['B1','Internal Medicine II','8 Weeks','20/9/2026 – 12/11/2026'],
          ['B2','General Surgery II','8 Weeks','15/11/2026 – 7/1/2027'],
          ['B3','Otorhinolaryngology','4 Weeks','10/1/2027 – 18/2/2027']
        ],
        2: [
          ['B1','Internal Medicine III','5 Weeks','21/2/2027 – 25/3/2027'],
          ['B2','General Surgery III','5 Weeks','28/3/2027 – 29/4/2027'],
          ['B3','Orthopedic Surgery & Traumatology','4 Weeks','2/5/2027 – 27/5/2027'],
          ['B4','Emergency Medicine','4 Weeks','30/5/2027 – 24/6/2027'],
          ['B5','Anesthesiology & Critical Care','2 Weeks','27/6/2027 – 8/7/2027']
        ]
      }
    }
  };
  global.MEDIX_ACADEMIC_YEARS = Object.freeze(years);
  global.medixGetAcademicBlocks = function (year, term) {
    return (years[Number(year)]?.terms?.[Number(term)] || []).map(([code,title,duration,dates],index) =>
      ({ academic_year:Number(year), academic_term:Number(term), block_code:code, title, duration, dates, sort_order:index+1 })
    );
  };
})(window);

/* Each page has one immutable scope. Changing it navigates to a fresh page. */
(function (global) {
  const url = new URL(location.href);
  const year = Number(url.searchParams.get('year')) || 2;
  const term = Number(url.searchParams.get('term')) || 1;
  const valid = global.medixGetAcademicBlocks(year, term).length > 0;
  const scope = Object.freeze({academic_year: valid ? year : 2, academic_term: valid ? term : 1});
  global.medixScope = scope;
  global.medixBlocks = global.medixGetAcademicBlocks(scope.academic_year, scope.academic_term);
  global.medixBlockCodes = global.medixBlocks.map(b => b.block_code);
  global.medixScopeKey = scope.academic_year + '/' + scope.academic_term;
  global.medixScopeQuery = query => query.eq('academic_year', scope.academic_year).eq('academic_term', scope.academic_term);
  global.medixScopedPath = block => 'Y' + scope.academic_year + '/T' + scope.academic_term + '/' + block;
  global.medixFillBlocks = (select, blocks = global.medixBlocks, all = false) => {
    if (!select) return;
    select.replaceChildren(...(all ? [new Option('كل البلوكات', '')] : []),
      ...blocks.map(b => new Option(b.block_code + ' — ' + b.title, b.block_code)));
  };
  global.medixEditorBlocks = profile => global.medixBlocks.filter(b =>
    (profile.assigned_scopes || []).some(a => a.academic_year === b.academic_year &&
      a.academic_term === b.academic_term && a.block_code === b.block_code));
  document.addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('div');
    bar.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:center;padding:10px;background:#171614;color:#f1d886';
    const y = document.createElement('select'), t = document.createElement('select');
    y.setAttribute('aria-label', 'الفرقة الدراسية');
    t.setAttribute('aria-label', 'الفصل الدراسي');
    for (const [number, data] of Object.entries(global.MEDIX_ACADEMIC_YEARS)) y.add(new Option(data.label, number));
    for (const number of [1,2]) t.add(new Option('الفصل الدراسي ' + number, number));
    y.value = scope.academic_year; t.value = scope.academic_term;
    const navigate = () => { url.searchParams.set('year', y.value); url.searchParams.set('term', t.value); location.assign(url.href); };
    y.addEventListener('change', navigate); t.addEventListener('change', navigate);
    bar.append(y,t); document.body.prepend(bar);
  });
})(window);
