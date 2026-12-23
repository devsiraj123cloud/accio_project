import './globals.css';

export const metadata = {
  title: 'Krikbuzz Live',
  description: 'Real-time cricket match centre with predictions, fan chat, and AI commentary',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
