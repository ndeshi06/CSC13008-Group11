import { useMemo, useState } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Building2, MapPin, Search } from "lucide-react";
import { Button } from "../components/ui/button";
import { fetchAllCinemas } from "../lib/api";

export function Component() {
  const [selectedCity, setSelectedCity] = useState("all");
  const [searchText, setSearchText] = useState("");

  const cinemasQuery = useQuery({
    queryKey: ["cinemas", "all"],
    queryFn: ({ signal }) => fetchAllCinemas({ signal }),
    staleTime: 60_000,
  });

  const cinemas = useMemo(
    () => (Array.isArray(cinemasQuery.data) ? cinemasQuery.data : []),
    [cinemasQuery.data],
  );

  const cities = useMemo(() => {
    const unique = new Set();
    for (const cinema of cinemas) {
      if (cinema.city) unique.add(cinema.city);
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b, "vi"));
  }, [cinemas]);

  const filteredCinemas = useMemo(() => {
    const query = searchText.trim().toLocaleLowerCase("vi");
    return cinemas.filter((cinema) => {
      if (selectedCity !== "all" && cinema.city !== selectedCity) return false;
      if (!query) return true;
      return `${cinema.name ?? ""} ${cinema.address ?? ""} ${cinema.city ?? ""}`
        .toLocaleLowerCase("vi")
        .includes(query);
    });
  }, [cinemas, selectedCity, searchText]);

  return (
    <section className="container catalog-page cinemas-page">
      <div className="page-heading">
        <p className="eyebrow">CINEMA / HỆ THỐNG RẠP</p>
        <h1>Hệ thống rạp</h1>
        <p>Danh sách cụm rạp đang hoạt động và lịch chiếu tương ứng tại từng địa điểm.</p>
      </div>

      <div className="cinema-public-toolbar">
        <label className="cinema-search-field" htmlFor="public-cinemas-search">
          <Search size={16} aria-hidden="true" />
          <input
            id="public-cinemas-search"
            type="search"
            placeholder="Tìm theo tên rạp, địa chỉ hoặc thành phố…"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
        </label>

        {cities.length > 0 && (
          <div className="cinema-status-filter" role="group" aria-label="Lọc rạp theo thành phố">
            <button
              type="button"
              className={`cinema-filter-pill${selectedCity === "all" ? " is-selected" : ""}`}
              aria-pressed={selectedCity === "all"}
              onClick={() => setSelectedCity("all")}
            >
              Tất cả ({cinemas.length})
            </button>
            {cities.map((city) => (
              <button
                key={city}
                type="button"
                className={`cinema-filter-pill${selectedCity === city ? " is-selected" : ""}`}
                aria-pressed={selectedCity === city}
                onClick={() => setSelectedCity(city)}
              >
                {city}
              </button>
            ))}
          </div>
        )}
      </div>

      {cinemasQuery.isPending && (
        <p role="status" className="muted">
          Đang tải danh sách hệ thống rạp…
        </p>
      )}

      {cinemasQuery.isError && (
        <div className="empty-panel" role="alert">
          <h2>Không thể tải danh sách rạp</h2>
          <p>{cinemasQuery.error.message || "Vui lòng thử lại sau."}</p>
          <Button type="button" variant="outline" onClick={() => cinemasQuery.refetch()}>
            Thử lại
          </Button>
        </div>
      )}

      {!cinemasQuery.isPending && !cinemasQuery.isError && filteredCinemas.length === 0 && (
        <div className="empty-panel">
          <h2>
            {cinemas.length === 0 ? "Chưa có cụm rạp đang hoạt động" : "Không tìm thấy cụm rạp phù hợp"}
          </h2>
          <p>
            {cinemas.length === 0
              ? "Hệ thống đang cập nhật danh sách rạp chiếu."
              : "Thử xóa từ khóa tìm kiếm hoặc chọn thành phố khác."}
          </p>
        </div>
      )}

      {!cinemasQuery.isPending && !cinemasQuery.isError && filteredCinemas.length > 0 && (
        <div className="cinemas-grid">
          {filteredCinemas.map((cinema) => (
            <article className="cinema-public-card" key={cinema.id}>
              <div className="cinema-public-card-head">
                <span className="cinema-city-pill">{cinema.city}</span>
                <Building2 size={18} aria-hidden="true" className="cinema-card-icon" />
              </div>
              <h2>{cinema.name}</h2>
              <p className="cinema-public-address">
                <MapPin size={15} aria-hidden="true" />
                <span>{cinema.address}</span>
              </p>
              <div className="cinema-public-card-actions">
                <Button asChild variant="outline">
                  <Link to={`/showtimes?cinemaId=${encodeURIComponent(cinema.id)}`}>
                    Xem lịch chiếu <ArrowUpRight size={15} aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
