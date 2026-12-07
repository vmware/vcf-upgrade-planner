(function () {
    'use strict';

    function valueFromStorage(key, fallback) {
        const value = window.localStorage.getItem(key);
        return value === null || value === '' ? (fallback || 'Not provided') : value;
    }

    function checkedLabel(key, label) {
        return window.localStorage.getItem(key) === 'true' ? `${label}: Selected` : `${label}: Not selected`;
    }

    function getPlanText() {
        if (typeof window.generateJiraSummaryText === 'function') {
            return window.generateJiraSummaryText();
        }
        return 'The generated upgrade plan was not available when this runbook was created.';
    }

    function stripHtml(value) {
        const parsed = new DOMParser().parseFromString(String(value || ''), 'text/html');
        return (parsed.body.textContent || '').replace(/\s+/g, ' ').trim();
    }

    function linksFromHtml(value) {
        const parsed = new DOMParser().parseFromString(String(value || ''), 'text/html');
        return Array.from(parsed.querySelectorAll('a[href]')).map(link => link.href).filter(Boolean);
    }

    function selected(key) {
        const element = document.getElementById(key) || document.getElementById(`${key}Check`);
        return element ? element.checked : window.localStorage.getItem(`${key}-selected`) === 'true';
    }

    function getPlanRows() {
        if (typeof allSteps === 'undefined' || !Array.isArray(allSteps)) return [];
        const rows = [];
        allSteps.forEach(step => {
            (step.phases || []).slice().sort((a, b) => a.number - b.number).forEach((phase, index) => {
                const prereqs = phase.data && Array.isArray(phase.data.prereqs)
                    ? phase.data.prereqs.map(stripHtml).filter(Boolean)
                    : [];
                const actions = phase.data && Array.isArray(phase.data.steps)
                    ? phase.data.steps.map(stripHtml).filter(Boolean)
                    : [];
                rows.push({
                    phase: `Phase ${step.number}`,
                    step: `Step ${index + 1}: ${stripHtml(phase.title)}`,
                    purpose: stripHtml(phase.description),
                    prerequisite: prereqs.join(' | '),
                    instructions: actions.join(' | '),
                    actions,
                    dependency: step.number > 1 ? `Complete Phase ${step.number - 1} successfully` : 'Approved change and completed pre-execution checks',
                    warnings: phase.data
                        ? (phase.data._injectedWarnings || []).concat(phase.data.notices || [])
                            .map(notice => {
                                const title = stripHtml(notice.title);
                                const bullets = Array.isArray(notice.bullets) ? notice.bullets.map(item => stripHtml(typeof item === 'object' ? item.text : item)).join(' | ') : '';
                                return [title, bullets].filter(Boolean).join(': ');
                            }).filter(Boolean).join(' | ')
                        : '',
                    documentation: phase.data && Array.isArray(phase.data.steps)
                        ? phase.data.steps.flatMap(linksFromHtml).join(' | ')
                        : '',
                    status: 'Not Started',
                    validation: '',
                    rollback: ''
                });
            });
        });
        return rows;
    }

    function getRunbookPrerequisites() {
        const prerequisites = [
            'Confirm approved change window, implementation owner, reviewer, and rollback decision owner.',
            'Verify current backups/snapshots and test that the documented restore procedure is usable.',
            'Review the generated compatibility/interoperability results for the selected source and target versions.',
            'Confirm DNS, forward/reverse name resolution, certificates, credentials, required ports, and network reachability.',
            'Record the current health state of vCenter, ESX, NSX, Operations, and selected optional components before starting.'
        ];

        const nsx = selected('nsx');
        const srm = selected('srm') || selected('replication');
        const elm = selected('elm') || (typeof elmSelected !== 'undefined' && elmSelected);

        if (elm && srm) {
            prerequisites.push('For ELM with SRM/VLR: take offline snapshots of the linked vCenter appliances and the SRM/VR appliances, document registrations, and plan SRM/VR reconfiguration and site-pair reconnection after ELM is broken.');
            prerequisites.push('Review KB 441406 before execution: [Breaking vCenter Enhanced Linked Mode (ELM) with VMware Live Recovery](https://knowledge.broadcom.com/external/article/441406/breaking-vcenter-enhanced-linked-mode-el.html).');
        } else if (elm && nsx) {
            prerequisites.push('For ELM with NSX and no SRM/VLR: review the ELM split procedure and confirm the selected phase is scheduled before the conversion/import action.');
            prerequisites.push('Review KB 370062 before execution: [Splitting Enhanced Linked Mode (ELM)](https://knowledge.broadcom.com/external/article/370062/splitting-enhanced-linked-mode-elm.html).');
        } else if (elm) {
            prerequisites.push('For standalone ELM: confirm all vCenter instances in the ELM ring are at the required upgrade point before breaking ELM.');
            prerequisites.push('Review the [Broadcom TechDocs procedure for deactivating ELM without downtime](https://techdocs.broadcom.com/us/en/vmware-cis/vcf/vcf-9-0-and-later/9-0/fleet-management/what-is/points-to-consider-while-setting-up-vmware-cloud-foundation-sso/how-to-deactivate-enhanced-link-mode-in-vcenter-without-downtime.html).');
        }

        if (nsx) {
            prerequisites.push('Confirm NSX Manager health, cluster status, backup availability, certificate validity, and management-plane connectivity before the NSX phase.');
        }
        if (selected('operations')) {
            prerequisites.push('Confirm VCF Operations health, capacity, backup/restore readiness, and compatibility with the selected target version.');
        }
        if (selected('automation')) {
            prerequisites.push('Confirm VCF Automation dependencies and the selected plan’s support restrictions before execution.');
        }
        if (selected('dsm')) {
            prerequisites.push('Confirm Data Services Manager backup, database/application health, and the required upgrade sequence.');
        }

        return prerequisites;
    }

    function getCabSummary(pageTitle, targetVersion, rows) {
        const warningCount = rows.filter(row => row.warnings).length;
        return [
            ['CAB Approval Summary'],
            ['Change title', pageTitle],
            ['Business purpose', 'Execute the generated VCF/VVF upgrade plan for the selected environment.'],
            ['Target version', targetVersion],
            ['Planned start', ''],
            ['Planned end', ''],
            ['Expected impact', 'Maintenance window required; impact depends on the selected phase and component.'],
            ['Risk level', warningCount ? 'Review generated warnings before approval' : 'Review compatibility results before approval'],
            ['Rollback owner', ''],
            ['Validation owner', ''],
            ['Approver decision', 'Approved / Not Approved / Needs Review'],
            ['Approval notes', ''],
            [],
            ['Approval checklist'],
            ['Compatibility results reviewed', 'Not Started'],
            ['Backups and restore procedure validated', 'Not Started'],
            ['Maintenance window approved', 'Not Started'],
            ['Stakeholders notified', 'Not Started'],
            ['Rollback decision owner assigned', 'Not Started']
        ];
    }

    function xmlEscape(value) {
        return String(value === undefined || value === null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
    }

    function xmlWorksheet(name, rows) {
        const body = rows.map(row => {
            const cells = row.map(value => `<Cell><Data ss:Type="String">${xmlEscape(value)}</Data></Cell>`).join('');
            return `<Row>${cells}</Row>`;
        }).join('');
        return `<Worksheet ss:Name="${xmlEscape(name)}"><Table>${body}</Table></Worksheet>`;
    }

    function downloadExcelWorkbook(filename, sheets) {
        const worksheets = sheets.map(sheet => xmlWorksheet(sheet.name, sheet.rows)).join('');
        const workbook = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Top"/><Font ss:FontName="Calibri" ss:Size="11"/></Style>
 </Styles>
 ${worksheets}
</Workbook>`;
        const blob = new Blob([workbook], { type: 'application/vnd.ms-excel' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.textContent = 'Download Excel runbook';
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
    }

    function getSupportDecision(pageTitle, targetVersion, rows) {
        const warnings = rows.map(row => row.warnings).filter(Boolean);
        return [
            ['Support / planning decision', 'Review before execution'],
            ['Plan', pageTitle],
            ['Target version', targetVersion],
            ['Generated warnings', warnings.length ? warnings.join(' | ') : 'No phase warnings were generated. Review compatibility cards and vendor guidance.'],
            ['Decision owner', ''],
            ['Decision', 'Approved / Not Approved / Needs Review'],
            ['Decision notes', '']
        ];
    }

    function requestedRunbookName(pageTitle) {
        const defaultName = pageTitle.replace(/\s*[—-]\s*Execution Runbook.*$/i, '').trim();
        const enteredName = window.prompt('Enter an environment name for the runbook file:', defaultName);
        if (enteredName === null) return null;
        const cleanedName = enteredName.trim().replace(/[^a-z0-9._ -]+/gi, '').replace(/\s+/g, '-');
        return cleanedName || 'vcf-upgrade';
    }

    function downloadText(filename, text) {
        const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.textContent = 'Download runbook';
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
    }

    window.exportRunbook = function () {
        const pageTitle = document.title || 'VCF Upgrade Runbook';
        const generatedAt = new Date().toISOString();
        const safeFilename = pageTitle.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
        const planText = getPlanText();
        const targetVersion = valueFromStorage('target-vcf91-version', 'Not selected');

        const runbook = [
            `# ${pageTitle} — Execution Runbook`,
            '',
            '> Generated by the VCF Upgrade Planner. Review all compatibility results and vendor guidance before execution.',
            '',
            '## Change Control',
            '',
            '- Change ticket: ______________________________',
            '- Implementation owner: _______________________',
            '- Reviewer/approver: __________________________',
            `- Generated: ${generatedAt}`,
            '- Planned start: ______________________________',
            '- Planned end: ________________________________',
            '',
            '## Selected Environment',
            '',
            `- vCenter: ${valueFromStorage('vcenter-version')}`,
            `- ESX: ${valueFromStorage('esx-version')}`,
            `- Target VCF/VVF version: ${targetVersion}`,
            `- ${checkedLabel('operations-selected', 'VCF Operations')}`,
            `- ${checkedLabel('automation-selected', 'VCF Automation')}`,
            `- ${checkedLabel('nsx-selected', 'NSX')} (${valueFromStorage('nsx-version')})`,
            `- ${checkedLabel('supervisor-selected', 'vSphere Supervisor')}`,
            `- ${checkedLabel('dsm-selected', 'Data Services Manager')} (${valueFromStorage('dsm-version')})`,
            `- ${checkedLabel('srm-selected', 'Site Recovery Manager')} (${valueFromStorage('srm-version')})`,
            '',
            '## Prerequisites and Pre-Execution Checklist',
            '',
            ...getRunbookPrerequisites().map(item => `- [ ] ${item}`),
            '',
            '### Phase-specific prerequisites from the generated plan',
            '',
            ...getPlanRows().filter(row => row.prerequisite).map(row => `- **${row.phase} — ${row.step}:** ${row.prerequisite}`),
            '',
            '## Generated Upgrade Plan',
            '',
            planText,
            '',
            '## Execution Tracking',
            '',
            'Record the operator, start/end time, result, and evidence for every phase in the plan above.',
            '',
            '| Phase | Status | Operator | Start | End | Evidence / Notes |',
            '|---|---|---|---|---|---|',
            '| Phase 1 | Not Started |  |  |  |  |',
            '| Phase 2 | Not Started |  |  |  |  |',
            '| Phase 3 | Not Started |  |  |  |  |',
            '| Additional phase(s) | Not Started |  |  |  |  |',
            '',
            '## Rollback and Stop Criteria',
            '',
            '- [ ] Rollback decision owner identified',
            '- [ ] Rollback procedure reviewed for the current phase',
            '- [ ] Stop if a prerequisite, compatibility check, or validation fails',
            '- [ ] Stop if the observed state differs from the generated plan',
            '- [ ] Record all deviations and obtain approval before continuing',
            '',
            '## Post-Execution Validation',
            '',
            '- [ ] vCenter health and services verified',
            '- [ ] ESX host connectivity and cluster health verified',
            '- [ ] NSX health and connectivity verified when selected',
            '- [ ] VCF Operations/Automation health verified when selected',
            '- [ ] Protected workloads and integrations validated',
            '- [ ] Monitoring and alerting confirmed',
            '- [ ] Change record updated with evidence and final result',
            '',
            '## Sign-Off',
            '',
            '- Implementation completed by: ____________________  Date: __________',
            '- Validation completed by: _________________________  Date: __________',
            '- Change closed by: ________________________________  Date: __________',
            ''
        ].join('\n');

        downloadText(`${safeFilename || 'vcf-upgrade'}-runbook.md`, runbook);
    };

    window.exportRunbookExcel = function () {
        const pageTitle = document.title || 'VCF Upgrade Runbook';
        const requestedName = requestedRunbookName(pageTitle);
        if (requestedName === null) return;
        const safeFilename = requestedName.replace(/[^a-z0-9._-]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
        const rows = getPlanRows();
        const prerequisites = getRunbookPrerequisites();
        const targetVersion = valueFromStorage('target-vcf91-version', 'Not selected');
        const planText = getPlanText();
        const summaryRows = [
            ['SUMMARY'],
            ['VCF Upgrade Runbook', pageTitle],
            ['Generated', new Date().toISOString()],
            ['Environment name', requestedName],
            ['vCenter', valueFromStorage('vcenter-version')],
            ['ESX', valueFromStorage('esx-version')],
            ['Target VCF/VVF version', targetVersion],
            ['VCF Operations', checkedLabel('operations-selected', 'VCF Operations')],
            ['VCF Automation', checkedLabel('automation-selected', 'VCF Automation')],
            ['NSX', `${checkedLabel('nsx-selected', 'NSX')} (${valueFromStorage('nsx-version')})`],
            ['vSphere Supervisor', checkedLabel('supervisor-selected', 'vSphere Supervisor')],
            ['Data Services Manager', `${checkedLabel('dsm-selected', 'Data Services Manager')} (${valueFromStorage('dsm-version')})`],
            ['SRM / VLR', `${checkedLabel('srm-selected', 'Site Recovery Manager')} (${valueFromStorage('srm-version')})`],
            ['Change ticket', ''],
            ['Implementation owner', ''],
            ['Reviewer / approver', ''],
            ['Planned maintenance window', ''],
            [],
            ...getSupportDecision(pageTitle, targetVersion, rows),
        ];
        const prerequisiteRows = [
            ['PREREQUISITES'],
            ['Prerequisite', 'Status', 'Owner', 'Evidence / Notes'],
            ...prerequisites.map(item => [item, 'Not Started', '', '']),
        ];
        const phaseRows = [
            ['PHASE EXECUTION'],
            ['Phase', 'Step', 'Purpose', 'Dependency / Gate', 'Prerequisites', 'Instructions', 'Warnings / Notices', 'Documentation', 'Status', 'Operator', 'Start', 'End', 'Validation / Evidence', 'Rollback Notes'],
            ...(rows.length ? rows.map(row => [row.phase, row.step, row.purpose, row.dependency, row.prerequisite, row.instructions, row.warnings, row.documentation, row.status, '', '', '', row.validation, row.rollback]) : [['', 'No generated phases available', '', '', '', '', '', '', 'Review plan', '', '', '', '', '']]),
        ];
        const detailedStepRows = [
            ['DETAILED ACTIONS'],
            ['Phase', 'Step', 'Action #', 'Action', 'Prerequisites / Gate', 'Status', 'Operator', 'Start', 'End', 'Evidence / Notes'],
            ...(rows.length ? rows.flatMap(row => (row.actions.length ? row.actions : ['No detailed action text was generated; review the phase documentation.']).map((action, index) => [row.phase, row.step, index + 1, action, row.dependency, 'Not Started', '', '', '', ''])) : [['', '', '', 'No generated actions available', '', 'Review plan', '', '', '', '']])
        ];
        const validationRows = [
            ['VALIDATION'],
            ['Validation item', 'Status', 'Owner', 'Evidence / Notes'],
            ['vCenter health and services verified', 'Not Started', '', ''],
            ['ESX host connectivity and cluster health verified', 'Not Started', '', ''],
            ['NSX health and connectivity verified when selected', 'Not Started', '', ''],
            ['VCF Operations / Automation health verified when selected', 'Not Started', '', ''],
            ['Protected workloads and integrations validated', 'Not Started', '', ''],
            ['Monitoring and alerting confirmed', 'Not Started', '', ''],
        ];
        const rollbackRows = [
            ['ROLLBACK AND STOP CRITERIA'],
            ['Control', 'Status', 'Owner', 'Notes'],
            ['Rollback decision owner identified', 'Not Started', '', ''],
            ['Rollback procedure reviewed for the current phase', 'Not Started', '', ''],
            ['Stop if a prerequisite, compatibility check, or validation fails', 'Not Started', '', ''],
            ['Stop if observed state differs from the generated plan', 'Not Started', '', ''],
            ['Record deviations and obtain approval before continuing', 'Not Started', '', ''],
        ];
        const signoffRows = [
            ['SIGN-OFF'],
            ['Role', 'Name', 'Date', 'Signature / Evidence'],
            ['Implementation owner', '', '', ''],
            ['Validation owner', '', '', ''],
            ['Change approver / closure owner', '', '', ''],
        ];
        const planNotesRows = [
            ['GENERATED PLAN NOTES'],
            ['The complete generated plan is included below for reference. Use the Phase Execution and Detailed Actions tabs for execution tracking.'],
            ...planText.split(/\r?\n/).map(line => [line])
        ];
        downloadExcelWorkbook(`${safeFilename || 'vcf-upgrade'}-runbook.xml`, [
            { name: 'Summary', rows: summaryRows },
            { name: 'CAB Summary', rows: getCabSummary(pageTitle, targetVersion, rows) },
            { name: 'Prerequisites', rows: prerequisiteRows },
            { name: 'Phase Execution', rows: phaseRows },
            { name: 'Detailed Actions', rows: detailedStepRows },
            { name: 'Validation', rows: validationRows },
            { name: 'Rollback', rows: rollbackRows },
            { name: 'Sign-off', rows: signoffRows },
            { name: 'Plan Notes', rows: planNotesRows }
        ]);
    };
}());
