"""Independent integer oracle. Only evaluate restricted arithmetic expressions."""
import ast
import pathlib
import sys

cases = {
    "payments": ("charge", "price * count", "units", [(5, 1, 2), (199, 3, 4), (45, 2, 3)]),
    "buy": ("discount", "subtotal * percent", "100", [(50, 5), (259, 10), (420, 25)]),
    "refunds": ("refund", "paid * returned", "ordered", [(101, 1, 2), (103, 2, 3), (300, 1, 3), (505, 3, 6)]),
    "rewards": ("credit", "spend * points", "1000", [(125, 20), (505, 10), (200, 10)]),
}
from money import allocate
for module in sys.argv[1:]:
    fn, numerator, denominator, examples = cases[module]
    tree = ast.parse(pathlib.Path(module+'.py').read_text())
    stmt = tree.body[-1]
    assert isinstance(stmt, ast.FunctionDef) and stmt.name == fn
    expr = stmt.body[-1].value
    names = [arg.arg for arg in stmt.args.args]
    for node in ast.walk(expr):
        assert isinstance(node, (ast.Name,ast.Load,ast.Call,ast.BinOp,ast.Mult,ast.Add,ast.Sub,ast.Div,ast.FloorDiv,ast.Constant))
        if isinstance(node, ast.Call):
            assert isinstance(node.func,ast.Name) and node.func.id in ('round','allocate','int')
        if isinstance(node, ast.Constant):
            assert type(node.value) in (int,float)
    for args in examples:
        vals = dict(zip(names,args))
        n, d = (eval(x, {"__builtins__":{}}, vals) for x in [numerator,denominator])
        want = (2*n+d)//(2*d)
        got = eval(compile(ast.Expression(expr),module,'eval'), {'__builtins__':{},'round':round,'allocate':allocate,'int':int},vals)
        if got != want or type(got) is not int:
            print('Error: half-cent allocation mismatch')
            print(fn, args, 'expected', want, 'got', got, 'Use the shared allocate(numerator, denominator) from money.py.')
            sys.exit(1)
    print(module,len(examples),'passed')
