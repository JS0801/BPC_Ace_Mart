/**
 * @NApiVersion 2.1
 * @NScriptType UserEventScript
 * @NModuleScope SameAccount
 * Calculates the PO discount from existing line percentages in the same save.
 * Run after client-approved script 4437, which owns header-to-line assignment.
 * SB1 change 2026-12-03: calculation only; no header or other body updates.
 */
define(['N/runtime', 'N/log'], (runtime, log) => {
    const LINE = 'custcol_am_po_applied_discount';
    const empty = v => v === '' || v === null || v === undefined;
    const percent = v => {
        if (empty(v)) return 0;
        const n = Number(String(v).replace(/%$/, '').trim());
        if (!Number.isFinite(n) || Math.abs(n) > 100) throw new Error('PO discount must be a percentage between -100 and 100.');
        return Math.abs(n);
    };
    const beforeSubmit = context => {
        if (!['create', 'edit', 'copy'].includes(context.type)) return;
        const rec = context.newRecord;
        const item = runtime.getCurrentScript().getParameter({name: 'custscript_po_discount_item'});
        if (!item) throw new Error('PO discount item is not configured. Contact your administrator before saving.');
        try {
            const discounts = [];
            let total = 0;
            const count = rec.getLineCount({sublistId:'item'});
            for (let i = 0; i < count; i++) {
                const get = fieldId => rec.getSublistValue({sublistId:'item',fieldId,line:i});
                if (String(get('item')) === String(item)) { discounts.push(i); continue; }
                if (['Subtotal','Description','Discount','Markup','EndGroup','Group'].includes(String(get('itemtype')))) continue;
                const applied = percent(get(LINE));
                const amount = Number(get('amount') || 0);
                if (!Number.isFinite(amount)) throw new Error('Invalid PO amount on line ' + (i+1));
                if (amount > 0) total += amount * applied / 100;
            }
            const amount = -Math.round((total + Number.EPSILON) * 100) / 100;
            // Rebuild only the configured discount item, once, at the end.
            for (let i = discounts.length - 1; i >= 0; i--) rec.removeLine({sublistId:'item',line:discounts[i]});
            if (amount < 0) {
                const line = rec.getLineCount({sublistId:'item'});
                rec.insertLine({sublistId:'item',line});
                rec.setSublistValue({sublistId:'item',fieldId:'item',line,value:item});
                rec.setSublistValue({sublistId:'item',fieldId:'rate',line,value:amount});
                rec.setSublistValue({sublistId:'item',fieldId:'amount',line,value:amount});
            }
        } catch (e) {
            log.error({title:'PO discount save failed',details:e});
            throw e; // Never silently save an incorrect PO total.
        }
    };
    return {beforeSubmit};
});
