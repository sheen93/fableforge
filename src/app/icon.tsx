import { ImageResponse } from 'next/og';
import {
  DOUBLE_F_LEFT_PATH,
  DOUBLE_F_RIGHT_PATH,
} from '@/components/shared/FableForgeBrand';

export const size = {
  width: 32,
  height: 32,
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
        }}
      >
        <svg
          width="28"
          height="28"
          viewBox="0 0 1000 1000"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path d={DOUBLE_F_LEFT_PATH} fill="#191817" />
          <path d={DOUBLE_F_RIGHT_PATH} fill="#191817" />
          <circle cx="500" cy="500" r="105" fill="#C84B31" />
        </svg>
      </div>
    ),
    {
      ...size,
    }
  );
}
