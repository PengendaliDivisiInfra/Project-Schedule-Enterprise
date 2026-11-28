'use client';

import React, { useMemo } from 'react';
import {
  buildQrAuthenticityPayload,
  type DocumentAuthenticityMeta,
} from '@/lib/utils/print-branding';

interface PrintAuthenticityStampProps extends DocumentAuthenticityMeta {
  qrSizePx?: number;
}

export function PrintAuthenticityStamp({
  docType,
  docNumber,
  companyName,
  projectName,
  issuedAt,
  amountLabel,
  qrSizePx = 56,
}: PrintAuthenticityStampProps) {
  const auth = useMemo(
    () =>
      buildQrAuthenticityPayload(
        { docType, docNumber, companyName, projectName, issuedAt, amountLabel },
        qrSizePx
      ),
    [docType, docNumber, companyName, projectName, issuedAt, amountLabel, qrSizePx]
  );

  return (
    <div
      style={{
        marginTop: '16px',
        padding: '8px 12px',
        border: '1px solid #cbd5e1',
        borderLeft: '3px solid #0f172a',
        borderRadius: '6px',
        backgroundColor: '#f8fafc',
        pageBreakInside: 'avoid',
        breakInside: 'avoid',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      <table style={{ width: '100%', borderCollapse: 'collapse', border: 'none' }}>
        <tbody>
          <tr>
            <td style={{ width: `${qrSizePx + 14}px`, verticalAlign: 'middle', border: 'none', padding: '0 10px 0 0' }}>
              <div
                style={{
                  display: 'inline-block',
                  padding: '3px',
                  backgroundColor: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: '4px',
                  lineHeight: 0,
                }}
                dangerouslySetInnerHTML={{ __html: auth.svg }}
              />
            </td>
            <td style={{ verticalAlign: 'middle', border: 'none', padding: 0, textAlign: 'left' }}>
              <div
                style={{
                  fontSize: '7.5pt',
                  fontWeight: 800,
                  letterSpacing: '0.8px',
                  textTransform: 'uppercase',
                  color: '#0f172a',
                }}
              >
                DIGITAL AUTHENTICITY STAMP • {docType || 'DOKUMEN RESMI'}
              </div>
              <div style={{ fontSize: '7.5pt', color: '#334155', marginTop: '2px' }}>
                No. Dokumen: <strong>{docNumber || '-'}</strong> &nbsp;|&nbsp; Kode Verifikasi:{' '}
                <strong style={{ fontFamily: 'monospace', color: '#0f172a' }}>{auth.verificationCode}</strong>
              </div>
              <div style={{ fontSize: '7pt', color: '#64748b', marginTop: '2px' }}>
                Diterbitkan secara elektronik oleh sistem <strong>{companyName || 'InfraControl PRO'}</strong> pada{' '}
                {auth.issuedAt}. Pindai QR untuk mencocokkan integritas dokumen.
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
