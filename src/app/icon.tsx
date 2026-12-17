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
          backgroundColor: '#F6F4EF',
          borderRadius: 112,
        }}
      >
        <div
          style={{
            width: 444,
            height: 444,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: '#FAF9F6',
            border: '4px solid #E2DFD7',
            borderRadius: 96,
            position: 'relative',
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
                fontSize: 272,
                fontWeight: 700,
                lineHeight: 0.9,
                letterSpacing: -8,
              }}
            >
              F
            </span>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 9999,
                backgroundColor: '#C84B31',
                marginLeft: 10,
                marginBottom: 18,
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
