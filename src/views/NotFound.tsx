import { Link } from 'react-router-dom';

export function NotFound({
  title = 'This platform does not exist',
  body,
}: {
  title?: string;
  body?: string;
}) {
  return (
    <section className="page narrow">
      <h1>{title}</h1>
      <p>{body ?? 'The page you asked for is not on the board. It may have been mistyped or removed.'}</p>
      <p>
        <Link to="/" className="btn">
          Back to departures
        </Link>
      </p>
    </section>
  );
}
