/* Regression tests for NSX/Avi transition ordering. */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const docsDir = path.join(__dirname, '..', 'docs');
const compatibility = require(path.join(docsDir, 'compat-data.json')).compatibility;
const releaseCatalog = require(path.join(docsDir, 'release-catalog.json'));
const plannerSource = fs.readFileSync(path.join(docsDir, 'index.html'), 'utf8');
const helperSource = fs.readFileSync(path.join(docsDir, 'nsx-avi-planning.js'), 'utf8');
const context = { window: { _compatUpgrade: compatibility, _releaseCatalog: releaseCatalog }, console };

vm.createContext(context);
vm.runInContext(helperSource, context, { filename: 'nsx-avi-planning.js' });

const prerequisite = context.window.createNsxAviPrerequisitePhase(
    '4.2.1.2',
    '9.1.2.0100',
    '31.2.3'
);

assert.ok(prerequisite, 'an NSX/Avi prerequisite should be generated');
assert.strictEqual(prerequisite.componentId, 'nsx_avi_prereq');
assert.match(prerequisite.title, /4\.2\.1\.2 → 9\.0\.2\.0/);
assert.match(prerequisite.data.steps[0], /4\.2\.1\.2/);
assert.match(prerequisite.data.steps[0], /9\.0\.2\.0/);

const aviTransitionPrerequisite = context.window.createNsxAviPrerequisitePhase(
    '4.1.2.4',
    '9.1.2.0100',
    '31.1.1'
);
assert.ok(aviTransitionPrerequisite, 'an Avi transition prerequisite should be generated');
assert.strictEqual(aviTransitionPrerequisite.componentId, 'avi_prereq');
assert.strictEqual(aviTransitionPrerequisite.skipStandardAviUpgrade, true, 'the prerequisite must replace the duplicate standard Avi phase');
assert.match(aviTransitionPrerequisite.title, /31\.1\.1 → 32\.1\.5/);

const alreadyCompatible = context.window.createNsxAviPrerequisitePhase(
    '9.1.2.0',
    '9.1.2.0100',
    '32.1.5'
);
assert.strictEqual(alreadyCompatible, null, 'no prerequisite is needed when the current Avi is already target-compatible');

assert.match(
    plannerSource,
    /function saveVcfSourceComponentVersions\(\)[\s\S]*?vcfAviCheck[\s\S]*?localStorage\.setItem\('avi-selected', 'true'\)[\s\S]*?localStorage\.setItem\('avi-version', vcfAviSel\.value\)/,
    'VCF navigation must persist the selected Avi source version for plan generation'
);

console.log('NSX_AVI_PHASE_ORDER_TEST_PASSED');
