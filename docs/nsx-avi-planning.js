/* Compatibility-aware NSX/Avi phase helpers. */
(function () {
    'use strict';

    function status(value) {
        if (value === 'yes') return 'yes';
        if (value === 'no') return 'no';
        if (value && typeof value === 'object') return value.s || 'unknown';
        return 'unknown';
    }

    function canonicalKey(matrix, value) {
        const wanted = String(value || '').trim().toLowerCase();
        const keys = new Set(Object.keys(matrix || {}));
        Object.keys(matrix || {}).forEach(function (key) {
            const row = matrix[key];
            if (row && typeof row === 'object') Object.keys(row).forEach(function (nestedKey) { keys.add(nestedKey); });
        });
        return Array.from(keys).find(function (key) {
            return key.toLowerCase() === wanted ||
                key.toLowerCase().startsWith(wanted + '.') ||
                wanted.startsWith(key.toLowerCase() + '.');
        }) || null;
    }

    function upgradeChain(matrix, from, to) {
        const source = canonicalKey(matrix, from);
        const target = canonicalKey(matrix, to);
        if (!source || !target || source === target) return [];

        const queue = [[source]];
        const visited = new Set([source]);
        while (queue.length) {
            const path = queue.shift();
            const last = path[path.length - 1];
            if (last === target) return path;
            Object.keys((matrix && matrix[last]) || {}).forEach(function (next) {
                if (status(matrix[last][next]) !== 'yes' || visited.has(next)) return;
                visited.add(next);
                queue.push(path.concat(next));
            });
        }
        return [];
    }

    function isCompatible(nsxVersion, aviVersion, matrix) {
        const nsxKey = canonicalKey(matrix, nsxVersion);
        if (!nsxKey || !matrix[nsxKey]) return null;
        const aviKey = canonicalKey(matrix[nsxKey], aviVersion);
        return aviKey ? status(matrix[nsxKey][aviKey]) : null;
    }

    // VCF patch builds can carry a component patch number while NSX remains on
    // the base NSX release (for example, VCF 9.1.2.0100 uses NSX 9.1.2.0).
    function normalizeNsxTarget(targetNsx) {
        const value = String(targetNsx || '').trim();
        return /^9\.\d+\.\d+\.\d+$/.test(value) ? value.replace(/^(9\.\d+\.\d+)\.\d+$/, '$1.0') : value;
    }

    function targetAviForNsxTarget(targetNsx) {
        const value = normalizeNsxTarget(targetNsx);
        const catalog = window._releaseCatalog && window._releaseCatalog.builds;
        const catalogAvi = catalog && Object.keys(catalog).reduce(function (found, build) {
            const entry = catalog[build];
            return found || (entry && entry.components && entry.components.nsx === value && entry.components.avi);
        }, '');
        if (catalogAvi) return catalogAvi;
        if (value === '9.1.2.0') return '32.1.5';
        if (value === '9.1.1.0') return '32.1.4';
        if (value === '9.1.0.0') return '32.1.0';
        return '';
    }

    window.normalizeNsxTargetVersion = normalizeNsxTarget;

    window.findNsxAviPrerequisite = function (currentNsx, targetNsx, currentAvi, targetAvi) {
        const compatibility = window._compatUpgrade || {};
        const pairMatrix = compatibility.nsx_avi;
        const upgradeMatrix = compatibility.nsx_upgrade;
        targetNsx = normalizeNsxTarget(targetNsx);
        if (!pairMatrix || !upgradeMatrix || !currentNsx || !targetNsx || !currentAvi) return null;
        // Older NSX releases already have a dedicated NSX-to-4.2 prerequisite phase in the
        // planners. This resolver extends the later 4.2.x/9.x paths without duplicating it.
        if (!/^(4\.2|9\.)/.test(String(currentNsx).trim())) return null;
        const currentPair = isCompatible(currentNsx, currentAvi, pairMatrix);
        const targetPair = targetAvi ? isCompatible(targetNsx, targetAvi, pairMatrix) : null;
        const targetAviAtSource = targetAvi ? isCompatible(currentNsx, targetAvi, pairMatrix) : null;
        if (currentPair !== 'no' && targetPair !== 'no' && targetAviAtSource !== 'no') return null;

        // Search all supported NSX paths instead of trusting one shortest path.
        // The matrix may expose a direct branch to 9.x that is valid for NSX but
        // not for the current Avi, while an older 4.2.x checkpoint is the safe
        // place to change Avi first.
        const source = canonicalKey(upgradeMatrix, currentNsx);
        const target = canonicalKey(upgradeMatrix, targetNsx);
        const queue = [[source]];
        const visited = new Set([source]);
        let found = null;
        while (queue.length) {
            const path = queue.shift();
            const last = path[path.length - 1];
            Object.keys((upgradeMatrix && upgradeMatrix[last]) || {}).forEach(function (next) {
                if (status(upgradeMatrix[last][next]) !== 'yes' || visited.has(next)) return;
                const nextPath = path.concat(next);
                visited.add(next);
                const currentAviWorksAtCheckpoint = isCompatible(next, currentAvi, pairMatrix) === 'yes';
                const targetAviWorksAtCheckpoint = !targetAvi || isCompatible(next, targetAvi, pairMatrix) === 'yes';
                if (!found && next !== target && currentAviWorksAtCheckpoint && targetAviWorksAtCheckpoint && upgradeChain(upgradeMatrix, next, target).length) {
                    found = {
                        version: next,
                        source: currentNsx,
                        target: targetNsx,
                        avi: currentAvi
                    };
                }
                queue.push(nextPath);
            });
            if (found) return found;
        }
        return null;
    };

    window.createNsxAviPrerequisitePhase = function (currentNsx, targetNsx, currentAvi) {
        const normalizedTarget = normalizeNsxTarget(targetNsx);
        const compatibility = window._compatUpgrade || {};
        const targetAvi = targetAviForNsxTarget(normalizedTarget);
        const prerequisite = window.findNsxAviPrerequisite(currentNsx, normalizedTarget, currentAvi, targetAvi);
        const currentPair = isCompatible(currentNsx, currentAvi, compatibility.nsx_avi);
        const targetPair = targetAvi && isCompatible(normalizedTarget, targetAvi, compatibility.nsx_avi);
        const currentAviMajor = parseInt(String(currentAvi || '').split('.')[0], 10);
        if (!prerequisite && currentAviMajor >= 30 && currentPair === 'yes' && targetPair === 'yes' && currentAvi !== targetAvi) {
            const title = 'Pre-Upgrade: Upgrade Avi Load Balancer (' + currentAvi + ' → ' + targetAvi + ') for NSX compatibility';
            return {
                number: 0,
                title: title,
                description: 'Upgrade Avi Load Balancer to the version supported by the target NSX release before upgrading NSX.',
                data: {
                    name: title,
                    steps: [
                        'Confirm the current NSX ' + currentNsx + ' and Avi Load Balancer ' + currentAvi + ' are healthy.',
                        'Upgrade Avi Load Balancer from ' + currentAvi + ' to ' + targetAvi + ' before upgrading NSX.',
                        'Verify NSX ' + normalizedTarget + ' is compatible with Avi Load Balancer ' + targetAvi + ' before continuing the VCF upgrade.'
                    ],
                    notices: [{
                        type: 'warning',
                        title: 'NSX/Avi Compatibility Prerequisite',
                        bullets: ['The current Avi version is compatible with the source NSX, but the target NSX requires Avi ' + targetAvi + '.']
                    }]
                },
                componentId: 'avi_prereq',
                skipStandardAviUpgrade: true
            };
        }
        if (!prerequisite) return null;
        const title = 'Pre-Upgrade: Upgrade NSX (' + prerequisite.source + ' → ' + prerequisite.version + ') for Avi compatibility';
        return {
            number: 0,
            title: title,
            description: 'Upgrade NSX to a version compatible with the selected Avi Load Balancer before upgrading Avi.',
            data: {
                name: title,
                steps: [
                    'Upgrade NSX from ' + prerequisite.source + ' to ' + prerequisite.version + ' before upgrading Avi Load Balancer ' + prerequisite.avi + '.',
                    'Confirm NSX health and verify NSX ' + prerequisite.version + ' is compatible with Avi Load Balancer ' + prerequisite.avi + '.',
                    'Continue with the Avi Load Balancer upgrade, then complete the remaining NSX upgrade phases to reach ' + prerequisite.target + '.'
                ],
                notices: [{
                    type: 'warning',
                    title: 'NSX/Avi Compatibility Prerequisite',
                    bullets: [
                        'The selected NSX/Avi combination is not compatible. NSX ' + prerequisite.version + ' is the first compatible NSX checkpoint on the supported path to ' + prerequisite.target + '.'
                    ]
                }]
            },
            componentId: 'nsx_avi_prereq'
        };
    };
}());
