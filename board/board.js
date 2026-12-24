const inquiryForm = document.querySelector("#inquiry-form");
const inquiryList = document.querySelector("#inquiry-list");
const inquiryCount = document.querySelector("#inquiry-count");
const emptyState = document.querySelector("#inquiry-empty");
const formMessage = document.querySelector("#form-message");
const categoryFilter = document.querySelector("#category-filter");
const pagination = document.querySelector("#inquiry-pagination");
const PAGE_SIZE = 10;
let hasLoadedInquiries = false;
let loadedInquiries = [];
let currentPage = 1;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

async function loadInquiries() {
  if (!hasLoadedInquiries) inquiryList.classList.add("is-loading");
  inquiryList.setAttribute("aria-busy", "true");
  try {
    const response = await fetch("/api/inquiries");
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "문의 목록을 불러오지 못했습니다.");
    loadedInquiries = result.inquiries || [];
    renderInquiries();
    hasLoadedInquiries = true;
  } catch (error) {
    inquiryList.classList.remove("is-loading");
    inquiryList.replaceChildren();
    inquiryCount.textContent = "!";
    inquiryList.hidden = true;
    pagination.hidden = true;
    emptyState.hidden = false;
    emptyState.querySelector("h3").textContent = "서버에 연결할 수 없어요";
    emptyState.querySelector("p").textContent = "페이지를 새로고침하거나 잠시 후 다시 시도해 주세요.";
    formMessage.textContent = error.message;
    formMessage.classList.add("error");
  } finally {
    inquiryList.classList.remove("is-loading");
    inquiryList.removeAttribute("aria-busy");
    inquiryList.removeAttribute("aria-label");
  }
}

function renderInquiries() {
  inquiryList.classList.remove("is-loading");
  const selectedCategory = categoryFilter.value;
  const filtered = loadedInquiries.filter((item) => selectedCategory === "all" || item.category === selectedCategory);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  currentPage = Math.min(Math.max(1, currentPage), pageCount);
  const pageItems = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  inquiryCount.textContent = String(filtered.length);
  emptyState.hidden = filtered.length > 0;
  inquiryList.hidden = filtered.length === 0;
  if (filtered.length === 0) {
    emptyState.querySelector("h3").textContent = "아직 등록된 문의가 없어요";
    emptyState.querySelector("p").textContent = "궁금한 점을 첫 문의로 남겨 주세요.";
  }

  inquiryList.innerHTML = pageItems.map((item) => `
    <article class="inquiry-card">
      <div class="inquiry-card-top">
        <span class="inquiry-category">${escapeHtml(item.category)}</span>
        <span class="inquiry-status">접수</span>
      </div>
      <h3>${escapeHtml(item.title)}</h3>
      <div class="inquiry-card-meta"><span>${escapeHtml(item.name)}</span><time datetime="${escapeHtml(item.createdAt)}">${escapeHtml(formatDate(item.createdAt))}</time></div>
      <p class="inquiry-preview">${escapeHtml(item.content)}</p>
    </article>
  `).join("");
  renderPagination(pageCount);
}

function renderPagination(pageCount) {
  pagination.hidden = pageCount <= 1;
  if (pageCount <= 1) {
    pagination.replaceChildren();
    return;
  }
  const button = (label, page, { current = false, disabled = false, ariaLabel } = {}) => `
    <button type="button" class="pagination-button${current ? " is-current" : ""}" data-page="${page}"${current ? ' aria-current="page"' : ""}${disabled ? " disabled" : ""}${ariaLabel ? ` aria-label="${ariaLabel}"` : ""}>${label}</button>`;
  const pages = Array.from({ length: pageCount }, (_, index) => index + 1)
    .map((page) => button(String(page), page, { current: page === currentPage, ariaLabel: `${page}쪽` }))
    .join("");
  pagination.innerHTML = button("‹ 이전", currentPage - 1, { disabled: currentPage === 1, ariaLabel: "이전 쪽" })
    + pages
    + button("다음 ›", currentPage + 1, { disabled: currentPage === pageCount, ariaLabel: "다음 쪽" });
}

pagination.addEventListener("click", (event) => {
  const target = event.target.closest("button[data-page]");
  if (!target || target.disabled) return;
  currentPage = Number(target.dataset.page);
  renderInquiries();
  document.querySelector(".inquiry-list-section").scrollIntoView({ block: "start" });
});

categoryFilter.addEventListener("change", () => {
  currentPage = 1;
  loadInquiries();
});

inquiryForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  formMessage.textContent = "";
  formMessage.classList.remove("error");
  if (!inquiryForm.reportValidity()) return;

  const formData = new FormData(inquiryForm);
  const inquiry = {
    category: String(formData.get("category") || "").trim(),
    name: String(formData.get("name") || "").trim(),
    title: String(formData.get("title") || "").trim(),
    content: String(formData.get("content") || "").trim(),
    private: formData.has("private")
  };
  const isCorrectionReport = inquiry.category === "정보 정정/제보";

  if (inquiry.name.length < 2 || inquiry.title.length < 2 || inquiry.content.length < 5) {
    formMessage.textContent = "작성자와 제목은 2자 이상, 문의 내용은 5자 이상 입력해 주세요.";
    formMessage.classList.add("error");
    return;
  }

  const submitButton = inquiryForm.querySelector("[type='submit']");
  submitButton.disabled = true;
  try {
    const response = await fetch("/api/inquiries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(inquiry)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "문의 저장에 실패했습니다.");

    inquiryForm.reset();
    currentPage = 1;
    formMessage.textContent = inquiry.private
      ? "비공개 요청으로 접수했습니다. 작성자·제목·본문은 저장되지 않으며, 관리자가 내용을 확인하거나 답변할 수 없습니다."
      : isCorrectionReport
      ? "제보가 접수되었습니다. 자동 반영되지는 않으며 공식 자료 확인 후 검토가 필요합니다."
      : "문의가 저장되었습니다.";
    await loadInquiries();
  } catch (error) {
    formMessage.textContent = error.message || "서버에 연결할 수 없습니다. 서버 상태를 확인해 주세요.";
    formMessage.classList.add("error");
  } finally {
    submitButton.disabled = false;
  }
});

loadInquiries();