import re

with open('/home/ubuntu/kapibala-repo/kapibala-fixe-learn-optimized (4).html', 'r') as f:
    content = f.read()

# 找到所有section/div/page标识
divs_with_id = re.findall(r'<(?:div|section|main)[^>]+id="([^"]+)"', content)
print("All IDs:", divs_with_id[:50])

# 找到所有注释
comments = re.findall(r'<!--\s*([^-]{1,80})\s*-->', content)
print("\nComments:", comments[:30])

# 找到所有class="page"
pages = re.findall(r'class="([^"]*page[^"]*)"', content)
print("\nPage classes:", pages[:20])

# 统计HTML结构
print("\nHTML length:", len(content))
print("Script tags:", content.count('<script'))
print("Style tags:", content.count('<style'))
