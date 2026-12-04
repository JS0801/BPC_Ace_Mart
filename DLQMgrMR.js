/**
 * @NApiVersion 2.x
 * @NScriptType MapReduceScript
 * @NModuleScope SameAccount
 */
define(['N/record', 'N/search', 'N/runtime', 'N/http', 'N/https', 'N/format', 'N/config', 'N/task', './WEUtils'],

function (record, search, runtime, http, https, format, config, task, WEUtils) {

    function getInputData() {

        var cleanupSearch = search.create({
            type: 'scheduledscriptinstance',
            filters: [search.createFilter(
        		{ name: 'internalid', join: 'scriptdeployment', operator: search.Operator.ANYOF, values: 'customdeploy_a1w_dlq_clean_mr' }),
               //search.createFilter( { name: 'status', operator: search.Operator.IS, values: 'Complete' })]
               search.createFilter({ name: 'percentcomplete', operator: search.Operator.LESSTHAN, values: [100] })]
        });

        var instanceResults = cleanupSearch.run();

        if (instanceResults.length == 0) {
            log.debug("Cleanup M/R Already running - exiting");
            return new Array();
        }

        return search.create({
            type: 'customrecord_a1wms_dnloadqueue',
            columns: [
        		'custrecord_a1w_dlq_doctype',
        		'custrecord_a1w_dlq_docid',
        		'custrecord_a1w_dlq_action',
        		'custrecord_a1w_dlq_qstamp',
        		'custrecord_a1w_dlq_cstamp'
            ],
            filters: [search.createFilter(
        		{ name: 'custrecord_a1w_dlq_cstamp', operator: search.Operator.ISEMPTY }),
        		search.createFilter({
        		    name: 'formulanumeric',
        		    operator: search.Operator.EQUALTO,
        		    values: 1,
        		    formula: 'CASE WHEN {custrecord_a1w_dlq_qstamp} = \'\' OR {custrecord_a1w_dlq_qstamp} > CURRENT_DATE - (10*(1/24/60)) THEN 0 ELSE 1 END'
        		})]
        });
    }

    function map(context) {

        var searchresult = JSON.parse(context.value);
        var type = searchresult.values.custrecord_a1w_dlq_doctype;
        context.write(type, context.value);
    }

    function reduce(context) {

        var cinfo = config.load({ type: config.Type.COMPANY_INFORMATION }); //Cost = 10  

        var script = runtime.getCurrentScript();
        var maxPerType = script.getParameter({ name: 'custscript_max_per_type' }) && script.getParameter({ name: 'custscript_max_per_type' }) > 0 ?
        		Math.min(script.getParameter({ name: 'custscript_max_per_type' }), context.values.length)
        		: context.values.length;

        for (var i = 0; i < maxPerType; i++) {

            if (runtime.getCurrentScript().getRemainingUsage() < 17) {
                log.debug('Reduce stage usage limit reached', 'remaining units: ' + runtime.getCurrentScript().getRemainingUsage());
                return;
            }

            var searchresult = JSON.parse(context.values[i]);
            var dnloadRes = WEUtils.requestDownload(searchresult.values.custrecord_a1w_dlq_docid, searchresult.values.custrecord_a1w_dlq_doctype, searchresult.values.custrecord_a1w_dlq_action);
            // var dnloadRes = requestDownload(searchresult.values.custrecord_a1w_dlq_docid, searchresult.values.custrecord_a1w_dlq_doctype, searchresult.values.custrecord_a1w_dlq_action);

            if (dnloadRes == 0) {

                var retry = 0;
                while (retry < 10) {
                    var update = {
                        type: 'customrecord_a1wms_dnloadqueue', id: searchresult.id,
                        values: { 'custrecord_a1w_dlq_qstamp': format.format({ value: new Date(), type: format.Type.DATETIMETZ, timezone: cinfo.getValue('timezone') }) }
                    };
                    var updateId = -1;
                    try {
                        updateId = record.submitFields(update);  //Cost = 2
                        break;
                    } catch (err) {
                        retry++;
                        log.debug({ title: 'Retry Update to DLQ ' + updateId, details: String(err) });
                    }
                }
            }
            else if (dnloadRes == 1) {
                record.submitFields({
                    type: 'customrecord_a1wms_dnloadqueue', id: searchresult.id,
                    values: {
                        'custrecord_a1w_dlq_qstamp': format.format({ value: new Date(), type: format.Type.DATETIMETZ, timezone: cinfo.getValue('timezone') }),
                        'custrecord_a1w_dlq_error': 'WCF Download Error - See Script Log'
                    }
                });
            }

        }
    }

    function summarize(summary) {

        //function sleepFor(sleepDuration) {
        //    var now = new Date().getTime();
        //    while (new Date().getTime() < now + sleepDuration) { /* do nothing */ }
        //}

        //summary.output.iterator().each(function (key, value) {
        //    sleepFor(1500);
        //    return true;
        //});

        try {
            var mrTask = task.create({ taskType: task.TaskType.MAP_REDUCE });
            mrTask.scriptId = 'customscript_a1w_dlq_clean_mr';
            mrTask.deploymentId = 'customdeploy_a1w_dlq_clean_mr';
            var mrTaskId = mrTask.submit();
        } catch (err) { }
    }

    return {
        getInputData: getInputData,
        map: map,
        reduce: reduce,
        summarize: summarize
    };

});
