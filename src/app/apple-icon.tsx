import { ImageResponse } from 'next/og';

export const size = {
  width: 180,
  height: 180,
};

export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#F6F4EF',
        }}
      >
        <div
          style={{
            width: 148,
            height: 148,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: '#FAF9F6',
            border: '2px solid #E2DFD7',
            borderRadius: 34,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'center',
            }}
          >
            <span
              style={{
                color: '#191817',
                fontFamily: 'Georgia, serif',
                fontSize: 94,
                fontWeight: 700,
                lineHeight: 0.9,
                letterSpacing: -3,
              }}
            >
              F
            </span>
            <div
              style={{
                width: 16,
                height: 16,
                borderRadius: 9999,
                backgroundColor: '#C84B31',
                marginLeft: 4,
                marginBottom: 6,
              }}
            />
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
