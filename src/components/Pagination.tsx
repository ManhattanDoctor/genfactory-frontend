import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatNumber } from '../lib/formatNumber';
export function Pagination({
  page,
  pages,
  setPage,
}: {
  page: number;
  pages: number;
  setPage: (page: number) => void;
}) {
  return pages > 1 ? (
    <div className="pagination">
      <button
        className="button"
        aria-label="Предыдущая страница"
        disabled={!page}
        onClick={() => setPage(page - 1)}
      >
        <ChevronLeft size={18} />
      </button>
      <span>
        {formatNumber(page + 1)} / {formatNumber(pages)}
      </span>
      <button
        className="button"
        aria-label="Следующая страница"
        disabled={page + 1 >= pages}
        onClick={() => setPage(page + 1)}
      >
        <ChevronRight size={18} />
      </button>
    </div>
  ) : null;
}
