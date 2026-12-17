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
          backgroundColor: '#090A0F',
        }}
      >
        <div
          style={{
            width: 144,
            height: 144,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: '#12151E',
            border: '3px solid rgba(245, 158, 11, 0.55)',
            borderRadius: 34,
            color: '#F59E0B',
            fontSize: 64,
            fontWeight: 800,
            letterSpacing: -2,
          }}
        >
          FF
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
