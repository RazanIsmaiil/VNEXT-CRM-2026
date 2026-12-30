import { getClient } from '@microsoft/power-apps/data';
import { dataSourcesInfo } from '../../../.power/schemas/appschemas/dataSourcesInfo';

export type QualifyPath =
  | 'reuse_both'
  | 'reuse_account_create_contact'
  | 'create_both';

export interface QualifyLeadRequest {
  LeadId: string;
  CreateAccount: boolean;
  CreateContact: boolean;
  CreateOpportunity: boolean;
}

export interface QualifyLeadResponse {
  AccountId?: string;
  ContactId?: string;
  OpportunityId?: string;
}

export interface QualifyLeadResult {
  success: boolean;
  data?: QualifyLeadResponse;
  error?: string;
}

export async function callQualifyLead(
  payload: QualifyLeadRequest
): Promise<QualifyLeadResult> {
  try {
    const client = getClient(dataSourcesInfo as any);

    const result = await client.executeAsync({
      dataverseRequest: {
        action: 'customapi',
        parameters: {
          operationName: 'vn_QualifyLead',
          tableName: 'vn_leads',
          body: {
            LeadId: payload.LeadId,
            CreateAccount: payload.CreateAccount,
            CreateContact: payload.CreateContact,
            CreateOpportunity: payload.CreateOpportunity,
          },
        },
      },
    });

    console.log('QUALIFY_RESULT:', result);
if (typeof result.data === 'string' && result.data.trim().startsWith('<')) {
  return {
    success: false,
    error: 'عاد الخادم بصفحة HTML بدلاً من استجابة Dataverse API — تحققي من مسار path.',
  };
}
    if (result && result.success !== false) {
      const responseData = (result.data ?? result) as QualifyLeadResponse;
      return {
        success: true,
        data: responseData,
      };
    }

    return {
      success: false,
      error: result?.error?.message || 'فشل استدعاء vn_QualifyLead.',
    };
  } catch (e) {
    console.error('QUALIFY_ERROR:', e);
    return {
      success: false,
      error: e instanceof Error ? e.message : 'حدث خطأ غير متوقع أثناء التأهيل.',
    };
  }
}