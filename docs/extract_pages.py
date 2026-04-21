import re
from bs4 import BeautifulSoup

with open('/home/ubuntu/kapibala-repo/kapibala-fixe-learn-optimized (4).html', 'r') as f:
    content = f.read()

soup = BeautifulSoup(content, 'html.parser')

# 找到所有 class="page" 的div
pages = soup.find_all(class_='page')
print(f"Found {len(pages)} pages")
for i, p in enumerate(pages):
    # 找到第一个有意义的子元素
    first_child = p.find()
    page_id = p.get('id', f'page-{i}')
    page_class = p.get('class', [])
    inner_text = p.get_text(strip=True)[:100]
    print(f"\n--- Page {i}: id={page_id}, class={page_class}")
    print(f"    Text preview: {inner_text}")
    
    # 找到顶部tab/section标识
    tabs = p.find_all(class_=re.compile(r'tab|ptab|nav'))
    if tabs:
        print(f"    Tabs: {[t.get_text(strip=True) for t in tabs[:5]]}")
