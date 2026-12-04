/**
 * @NApiVersion 2.x
 * @NScriptType UserEventScript
 * @NModuleScope SameAccount
 */
define(['N/record', 'N/search', 'N/task', 'N/runtime', './WEUtils'],

    function (record, search, task, runtime, WEUtils) {

        //function beforeLoad(scriptContext) {

        //}

        //function beforeSubmit(scriptContext) {

        //}

        function afterSubmit(scriptContext) {

            /** Weed out calls from WS user */
        	if (JSON.stringify(runtime.executionContext).replace(/\W+/g, " ").trim() === 'WEBSERVICES' && !checkCallingUser()) {
        		return;
        	}

            if (!scriptContext.newRecord || !scriptContext.newRecord.id) { 
            	log.debug('Document ID not determined - exiting');
            	return;
            }
            
            var idnum = scriptContext.newRecord.id;
            var recType = scriptContext.newRecord.type;
            var action = '';

            if (String(scriptContext.type) == 'delete') {
                action = 'Delete';
            } else if (String(scriptContext.type) == 'create' || String(scriptContext.type) == 'edit' || String(scriptContext.type) == 'approve'
                || String(scriptContext.type) == 'xedit' || String(scriptContext.type) == 'specialorder') {  //see bug 106771 for specialorder

            	var dnload = checkSavedSearch(idnum, recType, 'customsearch_a1w_trans_dnload_filter');
            	var dlete = checkSavedSearch(idnum, recType, 'customsearch_a1w_trans_delete_filter') && String(scriptContext.type) != 'create' ;
            	
                if (dnload && !dlete) {
                    action = 'Download';
                } else if (dlete && !dnload) {
                    action = 'Delete';
                } else if (dnload && dlete) {
                    log.debug('Record Found in both Download and Delete search - exiting', String(scriptContext.type) + ' record ' + idnum);
                    return;
                } else {
                    log.debug('Record Not Found In A Qualifying Search - exiting', String(scriptContext.type) + ' record ' + idnum);
                    return;
                }

            } else {
                log.debug('Unhandled UE Context - exiting', String(scriptContext.newRecord.type));
                return;
            }
            
            log.debug('Sending ' + action, String(scriptContext.type) + ' record ' + idnum);

            var dlqid = WEUtils.submitDlqRecord(scriptContext.newRecord.type, String(idnum), action);

            var dnloadResult = WEUtils.requestDownload(String(idnum), scriptContext.newRecord.type, action);

        }

        function checkSavedSearch(internalid, recType, searchid) {
            var found = false;
            var checkSearch = search.load({
                id: searchid,
            });

            if (checkSearch) {
                log.debug('search loaded for ' + searchid);
            }

            checkSearch.filters.push(search.createFilter({
                name: 'internalid',
                operator: search.Operator.ANYOF,
                values: [internalid]
            }));
            checkSearch.filters.push(search.createFilter({
                name: 'recordType',
                operator: search.Operator.IS,
                values: [recType]
            }));

            checkSearch.run().each(function (result) {

                log.debug('search result', JSON.stringify(result));
                if (result.id == parseInt(internalid)) {
                    found = true;
                    return false;
                }
            });

            return found;
        }

        function checkCallingUser() {
            var a1wIntParams = null;
            var wsUser = null;

            try { a1wIntParams = record.load({ type: 'customrecord_a1wms_params', id: '1' }); }
            catch (err) { log.debug(err.message); }

            try { wsUser = a1wIntParams.getValue({ fieldId: 'custrecord_a1w_ws_user_email' }); }
            catch (err) { log.debug(err.message); }

            if (!wsUser) {
                log.debug('Script Parameter Not Defined - Exiting', 'Please Define WS User in Integration Parameters Custom Record');
                return false;
            }

            var wsUsers = wsUser.split(",");
            for (var i = 0; i < wsUsers.length; i++) {
                if (JSON.stringify(runtime.executionContext).replace(/\W+/g, " ").trim() === 'WEBSERVICES' &&
                    runtime.getCurrentUser().email.toLowerCase() === wsUsers[i].toLowerCase()) {
                    return false;
                }
            }
            
            return true;
        }
        
        return {
            //beforeLoad: beforeLoad, 
            //beforeSubmit: beforeSubmit,
            afterSubmit: afterSubmit
        };

    });
