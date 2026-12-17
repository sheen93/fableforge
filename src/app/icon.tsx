import { ImageResponse } from 'next/og';

export const size = {
  width: 512,
  height: 512,
};

export const contentType = 'image/png';

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#090A0F',
          borderRadius: 112,
        }}
      >
        <div
          style={{
            width: 392,
            height: 392,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: '#12151E',
            border: '6px solid #1E2433',
            borderRadius: 84,
          }}
        >
          <div
            style={{
              width: 196,
              height: 196,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 48,
              backgroundColor: 'rgba(245, 158, 11, 0.14)',
              border: '4px solid rgba(245, 158, 11, 0.5)',
              color: '#F59E0B',
              fontSize: 108,
              fontWeight: 800,
              letterSpacing: -4,
            }}
          >
            FF
          </div>
          <div
            style={{
              marginTop: 22,
              color: '#F8FAFC',
              fontSize: 28,
              fontWeight: 700,
              letterSpacing: 3,
            }}
          >
            FABLEFORGE
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
