(function () {
    'use strict';

    const profiles = {
        simple: { controlPlane: 1, workers: 2 },
        'ha-small': { controlPlane: 3, workers: 3 },
        'ha-medium': { controlPlane: 3, workers: 3 },
        'ha-large': { controlPlane: 3, workers: 4 }
    };

    function getProfile() {
        const type = document.querySelector('#haRadio:checked') ? 'ha' : 'simple';
        const size = document.querySelector('#deploymentSize')?.value || 'small';
        return profiles[type === 'ha' ? `ha-${size}` : 'simple'] || profiles.simple;
    }

    function getInstanceType() {
        return /Additonal-VCF-Instance/i.test(window.location.pathname) ? 'additional' : 'first';
    }

    function calculate(profile, instanceType) {
        const additional = instanceType === 'additional';
        const runtime = profile.controlPlane + 1 + (additional ? 2 : profile.workers) + 2;
        const fqdnRows = additional
            ? [['VCF Services Runtime', 'vcf-msr02.vcf.lab', '192.168.11.240'], ['Instance Components', 'vcf-int02.vcf.lab', '192.168.11.241']]
            : [['VCF Services Runtime', 'vcf-msr01.vcf.lab', '192.168.10.240'], ['Instance Components', 'vcf-int01.vcf.lab', '192.168.10.241'], ['Fleet Components', 'vcf-flt01.vcf.lab', '192.168.10.242'], ['Identity Broker', 'vcf-idb01.vcf.lab', '192.168.10.243']];
        return {
            runtime,
            fqdnRows,
            rows: [['Control plane VMs', profile.controlPlane], ['Floating control plane VIP', 1], ['Day 0 worker VMs', additional ? 2 : profile.workers], ['Spare IPs for node replacement and upgrades', 2]]
        };
    }

    function makeTable(headers, rows) {
        const table = document.createElement('table');
        table.style.cssText = 'width:100%;border-collapse:collapse;margin:10px 0;font-size:.9rem;';
        const head = table.createTHead().insertRow();
        headers.forEach(value => { const cell = document.createElement('th'); cell.textContent = value; cell.style.cssText = 'padding:9px;text-align:left;background:var(--bg,#f1f6f8);border:1px solid var(--border-color,#c9d5db);'; head.appendChild(cell); });
        const body = table.createTBody();
        rows.forEach(row => { const tr = body.insertRow(); row.forEach(value => { const cell = tr.insertCell(); cell.textContent = value; cell.style.cssText = 'padding:9px;border:1px solid var(--border-color,#dce5e9);'; }); });
        return table;
    }

    function renderReport(managementRow) {
        const table = managementRow.closest('table');
        const host = table?.parentElement;
        if (!table || !host || host.querySelector('.vcf-ip-pool-plan-report')) return;
        const instanceType = getInstanceType();
        const result = calculate(getProfile(), instanceType);
        const subnet = instanceType === 'additional' ? '192.168.11' : '192.168.10';
        const report = document.createElement('section');
        report.className = 'vcf-ip-pool-plan-report';
        report.style.cssText = 'margin-top:18px;padding:18px;border:1px solid var(--border-color,#bcd6e3);border-radius:6px;background:var(--card-bg,#edf6fa);color:var(--text-primary,#253640);';
        const title = document.createElement('h3'); title.textContent = 'VCF Management Services IP Requirements'; title.style.margin = '0 0 12px'; report.appendChild(title);
        const summary = document.createElement('p'); summary.textContent = `${result.runtime + result.fqdnRows.length} total IPs · ${result.runtime} runtime pool IPs · ${result.fqdnRows.length} FQDN IPs`; summary.style.fontWeight = '600'; report.appendChild(summary);
        const divider = document.createElement('hr'); divider.style.cssText = 'border:0;border-top:1px solid var(--border-color,#c9d5db);margin:16px 0;'; report.appendChild(divider);
        const runtimeExplanation = document.createElement('div');
        const runtimeLabel = document.createElement('strong'); runtimeLabel.textContent = 'Estimated runtime pool IPs'; runtimeExplanation.appendChild(runtimeLabel);
        const runtimeDescription = document.createElement('div'); runtimeDescription.textContent = 'Day 0 and selected Day N services.'; runtimeExplanation.appendChild(runtimeDescription);
        report.appendChild(runtimeExplanation);
        report.appendChild(makeTable(['Runtime allocation', 'IPs'], result.rows));
        const fqdnExplanation = document.createElement('div');
        const fqdnLabel = document.createElement('strong'); fqdnLabel.textContent = 'FQDN IPs'; fqdnExplanation.appendChild(fqdnLabel);
        const fqdnDescription = document.createElement('div'); fqdnDescription.textContent = 'Static endpoint IPs outside the runtime pool.'; fqdnExplanation.appendChild(fqdnDescription);
        report.appendChild(fqdnExplanation);
        report.appendChild(makeTable(['FQDN endpoint', 'Example FQDN', 'Example IPv4'], result.fqdnRows));
        const poolTitle = document.createElement('h4'); poolTitle.textContent = 'Example runtime pool usage'; poolTitle.style.margin = '16px 0 6px'; report.appendChild(poolTitle);
        const poolNote = document.createElement('p'); poolNote.textContent = 'The runtime pool addresses shown here do not require DNS records.'; report.appendChild(poolNote);
        const hostBits = Math.ceil(Math.log2(result.runtime + 2));
        const poolRange = document.createElement('p'); poolRange.textContent = `Example range ${subnet}.1-${subnet}.${result.runtime}`; report.appendChild(poolRange);
        const pool = document.createElement('p'); pool.textContent = `Example CIDR ${subnet}.0/${32 - hostBits} (${2 ** hostBits - 2} usable IPs)`; report.appendChild(pool);
        const allocations = []; let address = 1;
        result.rows.forEach(([label, count]) => { for (let index = 1; index <= count; index += 1) allocations.push([count > 1 ? `${label} ${index}` : label, `${subnet}.${address++}`]); });
        report.appendChild(makeTable(['Node or reservation', 'Example IPv4 from node pool'], allocations));
        host.appendChild(report);
        table.querySelectorAll('tbody tr').forEach(row => { const name = row.cells[0]?.textContent.trim().toLowerCase(); if (['vcf management services', 'fleet component service', 'instance component service', 'vcf services runtime', 'identity broker'].includes(name)) row.hidden = true; });
        window.vcfIpPoolRuntime = result.runtime;
    }

    function scan() { document.querySelectorAll('table tbody tr').forEach(row => { if (row.cells[0]?.textContent.trim().toLowerCase() === 'vcf management services') renderReport(row); }); }
    function init() { scan(); new MutationObserver(scan).observe(document.body, { childList: true, subtree: true }); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
}());
