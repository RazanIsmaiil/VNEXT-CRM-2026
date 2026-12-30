/*!
 * Copyright (C) Microsoft Corporation. All rights reserved.
 * This file is auto-generated. Do not modify it manually.
 * Changes to this file may be overwritten.
 */

export const dataSourcesInfo = {
  "accounts": {
    "tableId": "",
    "version": "",
    "primaryKey": "accountid",
    "dataSourceType": "Dataverse",
    "apis": {}
  },
  "contacts": {
    "tableId": "",
    "version": "",
    "primaryKey": "contactid",
    "dataSourceType": "Dataverse",
    "apis": {}
  },
 "vn_leads": {
    "tableId": "",
    "version": "",
    "primaryKey": "vn_leadid",
    "dataSourceType": "Dataverse",
    "apis": {
      "vn_QualifyLead": {
        "name": "vn_QualifyLead",
        "path": "/api/data/v9.2/vn_QualifyLead",
        "method": "POST",
        "parameters": [
          { "name": "LeadId", "in": "body", "required": true, "type": "string" },
          { "name": "CreateAccount", "in": "body", "required": true, "type": "boolean" },
          { "name": "CreateContact", "in": "body", "required": true, "type": "boolean" },
          { "name": "CreateOpportunity", "in": "body", "required": true, "type": "boolean" }
        ]
      }
    }
  }
};
